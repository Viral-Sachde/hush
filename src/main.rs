//! Compiles `sites/*.toml` into ready-to-load Chrome and Firefox extensions.

use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashSet},
    error::Error,
    fs,
    path::Path,
};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Site {
    id: String,
    name: String,
    #[serde(default)]
    hosts: Vec<String>,
    /// Applies to sites the user adds, so it has no hosts of its own.
    #[serde(default)]
    generic: bool,
    #[serde(default)]
    vars: BTreeMap<String, String>,
    rules: Vec<Rule>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Rule {
    id: String,
    label: String,
    select: Vec<String>,
    #[serde(default)]
    paint: Paint,
    reveal: Option<String>,
}

#[derive(Deserialize, Default, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Paint {
    #[default]
    Filter,
    Ink,
}

fn is_slug(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn is_host(s: &str) -> bool {
    s.contains('.')
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'.')
}

/// Replaces each `@name` with its var until none are left.
fn expand(select: &str, vars: &BTreeMap<String, String>) -> Result<String> {
    let mut out = select.to_string();
    for _ in 0..16 {
        let Some(at) = out.find('@') else {
            return Ok(out);
        };
        let mut next = out[..at].to_string();
        for part in out[at + 1..].split('@') {
            let end = part
                .find(|c: char| !c.is_ascii_lowercase())
                .unwrap_or(part.len());
            let value = vars
                .get(&part[..end])
                .ok_or_else(|| format!("unknown var @{} in {select:?}", &part[..end]))?;
            next += value;
            next += &part[end..];
        }
        out = next;
    }
    Err(format!("vars refer to each other in a loop in {select:?}").into())
}

fn balanced(select: &str) -> bool {
    let mut open = Vec::new();
    let mut quote = None;
    for c in select.chars() {
        match (quote, c) {
            (Some(q), _) if q == c => quote = None,
            (Some(_), _) => {}
            (None, '\'' | '"') => quote = Some(c),
            (None, '(') => open.push(')'),
            (None, '[') => open.push(']'),
            (None, ')' | ']') if open.pop() != Some(c) => return false,
            _ => {}
        }
    }
    open.is_empty() && quote.is_none()
}

/// Browsers silently ignore `:has()` inside `:has()`, which would leave content readable.
fn nests_has(select: &str) -> bool {
    select.match_indices(":has(").any(|(at, open)| {
        let inner = &select[at + open.len()..];
        let mut depth = 1;
        let end = inner.find(|c| {
            depth += match c {
                '(' => 1,
                ')' => -1,
                _ => 0,
            };
            depth == 0
        });
        inner[..end.unwrap_or(inner.len())].contains(":has(")
    })
}

fn validate(site: &Site) -> Result<()> {
    if !is_slug(&site.id) {
        return Err(format!("bad site id {:?}", site.id).into());
    }
    if site.hosts.is_empty() != site.generic || !site.hosts.iter().all(|h| is_host(h)) {
        return Err(format!("{}: hosts must be plain lowercase host names", site.id).into());
    }
    let mut seen = HashSet::new();
    for rule in &site.rules {
        if !is_slug(&rule.id) || !seen.insert(&rule.id) {
            return Err(format!("{}: bad or repeated rule id {:?}", site.id, rule.id).into());
        }
        // One stray brace would silently disable every rule after it.
        if rule.select.is_empty()
            || rule.select.iter().chain(&rule.reveal).any(|s| {
                s.trim().is_empty()
                    || s.contains(['{', '}', ';', '@'])
                    || !balanced(s)
                    || nests_has(s)
            })
        {
            return Err(format!("{}/{}: bad selector", site.id, rule.id).into());
        }
        if (rule.paint == Paint::Ink) != rule.reveal.is_some() {
            return Err(format!("{}/{}: ink and reveal go together", site.id, rule.id).into());
        }
    }
    Ok(())
}

/// Blur is the default and attributes on `<html>` switch it off, so content is
/// covered even before the content script has read the settings.
fn compile_css(site: &Site, firefox: bool) -> String {
    let mut css = String::from(
        "html[data-hush=panic] body{filter:blur(28px)!important;pointer-events:none!important;user-select:none!important}\n",
    );
    for rule in &site.rules {
        let gate = format!(
            "html:not([data-hush=off],[data-hush=panic],[data-hush-off~={}])",
            rule.id
        );
        if let Some(reveal) = &rule.reveal {
            css += &ink_css(&gate, &rule.select.join(","), reveal, firefox);
            continue;
        }
        // Each selector gets its own block: one the browser cannot parse must not drop the others.
        for select in &rule.select {
            css += &format!(
                "{gate} :is({select}){{filter:blur(var(--hush-blur,8px))!important}}\n\
                 @media(prefers-reduced-motion:no-preference){{{gate} :is({select}){{transition:filter 90ms ease-out!important}}}}\n\
                 {gate}:not([data-hush-peek=off]) :is({select}):hover{{filter:none!important}}\n"
            );
        }
    }
    css
}

/// Covers text with its own blurred shadow. Selected text and gradient-filled text
/// have separate paint paths that would otherwise show the letters.
fn ink_css(gate: &str, select: &str, reveal: &str, firefox: bool) -> String {
    // In Firefox, currentColor in a text shadow means the fill, which is transparent here.
    // Grey shows on light and dark pages alike.
    let ink = if firefox { "#808080" } else { "currentColor" };
    let peek = format!("{gate}:not([data-hush-peek=off])");
    format!(
        "{gate} :is({select}){{-webkit-text-fill-color:transparent!important;text-shadow:0 0 var(--hush-blur,8px) {ink}!important;-webkit-background-clip:border-box!important;background-clip:border-box!important}}\n\
         {gate} :is({select})::selection{{-webkit-text-fill-color:transparent!important;color:transparent!important}}\n\
         {peek} :is({select}):is(:is({reveal}):hover,:is({reveal}):hover *,:hover:not(:has(:hover))){{-webkit-text-fill-color:currentColor!important;text-shadow:none!important}}\n"
    )
}

fn sites_js(sites: &[Site]) -> String {
    let list: Vec<Value> = sites
        .iter()
        .map(|s| {
            let rules: Vec<Value> = s
                .rules
                .iter()
                .map(|r| json!({"id": r.id, "label": r.label}))
                .collect();
            json!({"id": s.id, "name": s.name, "hosts": s.hosts, "generic": s.generic, "rules": rules})
        })
        .collect();
    format!("globalThis.HUSH_SITES = {};\n", Value::from(list))
}

fn manifest(sites: &[Site], firefox: bool) -> Value {
    let icons = json!({
        "16": "icons/icon-16.png", "32": "icons/icon-32.png",
        "48": "icons/icon-48.png", "128": "icons/icon-128.png"
    });
    let scripts: Vec<Value> = sites
        .iter()
        .filter(|s| !s.generic)
        .map(|s| {
            let matches: Vec<String> = s.hosts.iter().map(|h| format!("https://{h}/*")).collect();
            json!({
                "matches": matches,
                "css": [format!("sites/{}.css", s.id)],
                "js": ["sites.js", "content.js"],
                "run_at": "document_start"
            })
        })
        .collect();
    let mut m = json!({
        "manifest_version": 3,
        "name": "Hush",
        "version": env!("CARGO_PKG_VERSION"),
        "description": "Blurs WhatsApp Web, and any site you choose, until you hover. No tracking, no servers, open source.",
        "permissions": ["storage", "activeTab", "scripting"],
        "optional_host_permissions": ["https://*/*", "http://*/*"],
        "icons": icons,
        "action": {"default_title": "Hush", "default_popup": "popup/popup.html", "default_icon": icons},
        "content_scripts": scripts,
        "commands": {
            "toggle": {"suggested_key": {"default": "Alt+Shift+X"}, "description": "Turn Hush on or off"},
            "panic": {"suggested_key": {"default": "Alt+Shift+Z"}, "description": "Blur the whole page"}
        },
        "content_security_policy": {"extension_pages": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"}
    });
    if firefox {
        m["background"] = json!({"scripts": ["sites.js", "background.js"]});
        m["browser_specific_settings"] = json!({"gecko": {
            "id": "hush@hush.local",
            "strict_min_version": "140.0",
            "data_collection_permissions": {"required": ["none"]}
        }});
    } else {
        m["background"] = json!({"service_worker": "background.js"});
        m["minimum_chrome_version"] = json!("111");
    }
    m
}

fn copy_dir(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let name = entry.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &to.join(name))?;
        } else {
            fs::copy(entry.path(), to.join(name))?;
        }
    }
    Ok(())
}

fn load_sites(dir: &Path) -> Result<Vec<Site>> {
    let mut sites = Vec::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.extension().is_some_and(|e| e == "toml") {
            let mut site: Site = toml::from_str(&fs::read_to_string(&path)?)
                .map_err(|e| format!("{}: {e}", path.display()))?;
            for select in site.rules.iter_mut().flat_map(|r| &mut r.select) {
                *select =
                    expand(select, &site.vars).map_err(|e| format!("{}: {e}", path.display()))?;
            }
            validate(&site)?;
            sites.push(site);
        }
    }
    sites.sort_by(|a, b| a.id.cmp(&b.id));
    if sites.windows(2).any(|w| w[0].id == w[1].id) {
        return Err("two sites share an id".into());
    }
    Ok(sites)
}

fn main() -> Result<()> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let sites = load_sites(&root.join("sites"))?;
    for target in ["chrome", "firefox"] {
        let out = root.join("dist").join(target);
        if out.exists() {
            fs::remove_dir_all(&out)?;
        }
        copy_dir(&root.join("ext"), &out)?;
        fs::create_dir_all(out.join("sites"))?;
        for site in &sites {
            fs::write(
                out.join(format!("sites/{}.css", site.id)),
                compile_css(site, target == "firefox"),
            )?;
        }
        fs::write(out.join("sites.js"), sites_js(&sites))?;
        fs::write(
            out.join("manifest.json"),
            serde_json::to_string_pretty(&manifest(&sites, target == "firefox"))?,
        )?;
        println!("built {}", out.display());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn site(select: &str) -> Site {
        Site {
            id: "demo".into(),
            name: "Demo".into(),
            hosts: vec!["demo.example".into()],
            generic: false,
            vars: BTreeMap::new(),
            rules: vec![Rule {
                id: "names".into(),
                label: "Names".into(),
                select: vec![select.into()],
                paint: Paint::Filter,
                reveal: None,
            }],
        }
    }

    #[test]
    fn bundled_sites_are_valid() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("sites");
        assert!(!load_sites(&dir).unwrap().is_empty());
    }

    #[test]
    fn rejects_css_injection_and_wide_hosts() {
        assert!(validate(&site(".a{} body")).is_err());
        let mut wide = site(".a");
        wide.hosts = vec!["*.example.com".into()];
        assert!(validate(&wide).is_err());
    }

    #[test]
    fn rejects_unbalanced_selectors() {
        for bad in [":is(.a", ".a)", "[x=']", "[x)", ":has(:not(:has(a)))"] {
            assert!(validate(&site(bad)).is_err(), "{bad}");
        }
        assert!(validate(&site("[x=')'] :is(.a):has(b):has(c)")).is_ok());
    }

    #[test]
    fn expands_vars() {
        let vars = |list: &[(&str, &str)]| {
            list.iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect::<BTreeMap<_, _>>()
        };
        let ok = vars(&[("a", ".x @b"), ("b", ".y")]);
        assert_eq!(expand("@a:not(@b *)", &ok).unwrap(), ".x .y:not(.y *)");
        assert!(expand("@nope", &ok).is_err());
        assert!(expand("@a", &vars(&[("a", "@a")])).is_err());
    }

    #[test]
    fn blurs_by_default() {
        let css = compile_css(&site(".a"), false);
        assert!(css.contains("[data-hush-off~=names]) :is(.a){filter:blur("));
    }

    #[test]
    fn installs_without_access_to_other_sites() {
        for firefox in [false, true] {
            let m = manifest(&[site(".a")], firefox);
            assert_eq!(
                m["permissions"],
                json!(["storage", "activeTab", "scripting"])
            );
            assert_eq!(
                m["content_scripts"][0]["matches"],
                json!(["https://demo.example/*"])
            );
            assert!(m.get("host_permissions").is_none());
        }
    }
}
