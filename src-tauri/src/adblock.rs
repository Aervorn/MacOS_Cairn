//! Bloqueur de publicités de la vue « page réelle » : règles de blocage WebKit (réseau + éléments masqués).

const DOMAINS: &[&str] = &[
    "doubleclick.net", "googlesyndication.com", "googleadservices.com", "googletagservices.com", "googletagmanager.com",
    "google-analytics.com", "adservice.google.com", "pagead2.googlesyndication.com", "adnxs.com", "adsrvr.org",
    "advertising.com", "amazon-adsystem.com", "criteo.com", "criteo.net", "taboola.com", "outbrain.com",
    "scorecardresearch.com", "quantserve.com", "quantcount.com", "moatads.com", "pubmatic.com", "rubiconproject.com",
    "openx.net", "casalemedia.com", "indexww.com", "smartadserver.com", "33across.com", "media.net", "yieldmo.com",
    "teads.tv", "sharethrough.com", "bidswitch.net", "contextweb.com", "lijit.com", "sovrn.com", "zemanta.com",
    "revcontent.com", "mgid.com", "adform.net", "adroll.com", "hotjar.com", "hotjar.io", "mouseflow.com",
    "fullstory.com", "crazyegg.com", "optimizely.com", "chartbeat.com", "chartbeat.net", "parsely.com", "newrelic.com",
    "nr-data.net", "bluekai.com", "demdex.net", "omtrdc.net", "everesttech.net", "krxd.net", "exelator.com",
    "rlcdn.com", "liveramp.com", "tapad.com", "agkn.com", "adsymptotic.com", "serving-sys.com", "flashtalking.com",
    "adition.com", "adtech.de", "adtechus.com", "gumgum.com", "triplelift.com", "kargo.com", "connatix.com",
    "undertone.com", "spotxchange.com", "springserve.com", "stickyadstv.com", "adsafeprotected.com", "doubleverify.com",
    "iasds01.com", "imrworldwide.com", "zedo.com", "ads-twitter.com", "analytics.twitter.com", "ads.linkedin.com",
    "px.ads.linkedin.com", "snap.licdn.com", "analytics.tiktok.com", "ads.tiktok.com", "ads.yahoo.com",
    "analytics.yahoo.com", "adsystem.com", "tribalfusion.com", "yandex.ru/ads", "mc.yandex.ru", "an.yandex.ru",
    "pixel.facebook.com", "ads.reddit.com", "events.reddit.com", "alb.reddit.com", "pixel-config.reddit.com",
    "adblade.com", "adcolony.com", "applovin.com", "unity3d.com/ads", "inmobi.com", "mopub.com", "smaato.net",
    "bat.bing.com", "clarity.ms", "ad.doubleclick.net", "cdn.segment.com", "api.segment.io", "static.ads-twitter.com",
    "popads.net", "popcash.net", "propellerads.com", "exoclick.com", "juicyads.com", "trafficjunky.com",
    "adsterra.com", "hilltopads.net", "revenuehits.com", "clickadu.com", "onclickads.net",
];

/// Éléments de publicité masqués par leurs sélecteurs usuels
const HIDDEN: &str = ".adsbygoogle, ins.adsbygoogle, [id^=\"google_ads_\"], [id^=\"div-gpt-ad\"], .ad-banner, .ad-slot, \
    .advert, .advertisement, [data-ad-slot], [data-google-query-id], [aria-label=\"Advertisement\"], [aria-label=\"Publicité\"], \
    iframe[src*=\"doubleclick.net\"], iframe[src*=\"googlesyndication.com\"], .sponsored-content, .taboola, .OUTBRAIN";

/// Règles au format JSON de WebKit (WKContentRuleList)
pub fn rules_json() -> String {
    let mut rules: Vec<serde_json::Value> = DOMAINS
        .iter()
        .map(|d| {
            let (host, path) = d.split_once('/').map(|(h, p)| (h, format!("/{p}"))).unwrap_or((d, String::new()));
            let host = host.replace('.', "\\.");
            let filter = if path.is_empty() {
                format!("^https?://([^/]+\\.)?{host}[:/]")
            } else {
                format!("^https?://([^/]+\\.)?{host}{path}")
            };
            serde_json::json!({ "trigger": { "url-filter": filter }, "action": { "type": "block" } })
        })
        .collect();
    rules.push(serde_json::json!({
        "trigger": { "url-filter": ".*" },
        "action": { "type": "css-display-none", "selector": HIDDEN }
    }));
    serde_json::Value::Array(rules).to_string()
}
