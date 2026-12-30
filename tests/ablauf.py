"""Ablauftests Netflow in Handybreite und am PC. Braucht playwright, Node 22 und eine ClickHouse-Datenbank mit der Akvorado-Tabelle flows:
NF_CH=http://127.0.0.1:8123 NF_CHPW=<Passwort> python3 tests/ablauf.py   (Testdaten: tests/testdaten.sql). SHOT=<Ordner> legt Bilder ab."""
import os, re, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); P = 8596; B = f"http://127.0.0.1:{P}"; PW = "testtest12"; SHOT = os.environ.get("SHOT"); CH = os.environ.get("NF_CH", "http://127.0.0.1:8123"); CHPW = os.environ["NF_CHPW"]
ENV = dict(os.environ, PORT=str(P), DATA_DIR=tempfile.mkdtemp(), TZ="Europe/Berlin")
subprocess.run(["node", "--no-warnings", "server/konto.js", "passwort", "Linn"], cwd=ROOT, env=ENV, input=PW + "\n", text=True, stdout=subprocess.DEVNULL)
srv = [subprocess.Popen(["node", "--no-warnings", "server/index.js"], cwd=ROOT, env=ENV), subprocess.Popen(["node", "tests/unifi_attrappe.js"], cwd=ROOT, env=dict(os.environ, PORT="8597"))]
fails = []
def ok(n, c, i=""):
    print(("ok      " if c else "FEHLER  ") + n + (f"  [{i}]" if not c and i != "" else "")); c or fails.append(n)
def lauf(br, name, w, h, farbe, handy):
    x = br.new_context(viewport={"width": w, "height": h}, has_touch=handy, is_mobile=handy, locale="de-DE", timezone_id="Europe/Berlin", color_scheme=farbe, service_workers="block"); g = x.new_page(); er = []; W = g.wait_for_timeout
    g.on("pageerror", lambda e: er.append(str(e))); g.on("console", lambda m: m.type == "error" and "Failed to load" not in m.text and er.append(m.text))
    shot = lambda n: SHOT and g.screenshot(path=f"{SHOT}/{name}-{n}.png"); breit = lambda: g.evaluate("document.documentElement.scrollWidth-innerWidth"); T = lambda s: g.inner_text(s); toast = lambda: T(".toast") if g.locator(".toast").count() else ""; full = lambda: g.locator(".full").count(); nav = lambda t: (g.click(f"nav [data-tab={t}]"), W(500))
    print(f"--- {name}"); g.goto(B); g.wait_for_selector("#f-name"); g.fill("#f-name", "Linn"); g.fill("#f-pw", "falsch"); g.keyboard.press("Enter"); W(400); ok("Falsches Passwort wird gemeldet", "falsch" in toast(), toast()); g.fill("#f-pw", PW); g.keyboard.press("Enter"); g.wait_for_selector("nav"); W(900)
    if handy:
        ok("Ohne Verbindung steht ein Hinweis mit Knopf da", g.locator(".note [data-mehr=verb]").count() >= 1); g.locator(".note [data-mehr=verb]").first.click(); W(500)
        g.fill("[data-art=ch] [name=url]", CH.replace("http://", "")); g.fill("[data-art=ch] [name=key]", "falsch"); g.click("[data-art=ch] [data-sp]"); W(900); ok("Falsches Datenbank-Passwort wird erklärt", "Passwort passt nicht" in T("[data-art=ch] .st"), T("[data-art=ch] .st"))
        g.fill("[data-art=ch] [name=key]", CHPW); g.click("[data-art=ch] [data-sp]"); W(1500); ok("Datenbank verbunden", "Verbunden" in T("[data-art=ch] .st"), T("[data-art=ch] .st"))
        g.fill("[data-art=unifi] [name=url]", "http://127.0.0.1:8597"); g.go_back(); W(500); ok("Zurück mit Änderungen fragt nach", g.locator("text=Änderungen übernehmen?").count() == 1); g.keyboard.press("Escape"); W(400); ok("Schließen der Rückfrage lässt die Seite offen", full() == 1 and g.locator(".dlg").count() == 0)
        g.fill("[data-art=unifi] [name=key]", "testschluessel"); g.click("[data-art=unifi] [data-sp]"); W(1200); ok("UniFi verbunden", "7 Geräte" in T("[data-art=unifi] .st"), T("[data-art=unifi] .st")); shot("verbindungen"); g.go_back(); W(500); ok("Danach ohne Rückfrage zurück", full() == 0)
        r = x.request.get(B + "/api/verbindung").text(); ok("Zugangsdaten werden nie ausgeliefert", CHPW not in r and "testschluessel" not in r)
    g.wait_for_function("document.querySelectorAll('#lv [data-ip]').length>2", timeout=12000); W(700); ok("Live-Rate oben", re.match(r"[\d.,]+$", T("#ld")) and T("#ld") != "0", T("#ld")); ok("Gerätename aus UniFi", "Spiele-PC" in T("#lv")); ok("Symbole passen zum Gerät", len(set(g.eval_on_selector_all("#lv .ic svg", "l=>l.map(x=>x.innerHTML)"))) >= 3); ok("Farben im Flussbild wiederholen sich nicht", (lambda f: len(set(f)) == len(f))(g.eval_on_selector_all("#sk .n[data-s=l] rect", "l=>l.map(x=>x.getAttribute('fill'))"))); ok("Ruhendes Gerät fehlt bei „gerade“", "Tablet" not in T("#lv")); ok("Flussbild", g.locator("#sk .n").count() > 5); ok("Verlauf mit 24 Balken", g.locator("main [data-b]").count() == 24, g.locator("main [data-b]").count()); shot("start"); SHOT and g.screenshot(path=f"{SHOT}/{name}-start-ganz.png", full_page=True)
    g.locator("#sk .n").first.click(); y = g.evaluate("scrollY"); z = T("#skr"); g.wait_for_timeout(6500); ok("Auffrischen springt nicht und behält die Auswahl", g.evaluate("scrollY") == y and T("#skr") == z, (y, g.evaluate("scrollY")))
    g.locator("#skr [data-go]").click(); W(900); ok("Einzelseite des Geräts", full() == 1 and "Download" in T(".full .kp") and g.locator(".full [data-b]").count() == 24); g.locator(".full [data-b]").nth(1).click(); W(150); ok("Balken ablesbar", "1 bis 2 Uhr" in T(".full .read"), T(".full .read")); ok("Letzte Verbindungen", g.locator(".full [data-c]").count() > 0); shot("geraet")
    g.locator(".full [data-rg='2']").click(); g.wait_for_function("document.querySelectorAll('.full [data-b]').length===30", timeout=15000); ok("30 Tage zeigt 30 Balken", g.locator(".full [data-b]").count() == 30, g.locator(".full [data-b]").count())
    g.locator(".full [data-edit]").click(); W(400); n = g.locator(".full").last; n.locator("input").fill("Rechner Test"); g.go_back(); W(500); g.locator(".dlg .btn", has_text="Übernehmen").click(); W(900); ok("Umbenennen über die Rückfrage", full() == 1 and T(".full h2") == "Rechner Test", T(".full h2"))
    g.locator(".full [data-edit]").click(); W(400); n = g.locator(".full").last; n.locator("[data-leer]").click(); n.locator("[data-save]").click(); W(800); ok("Leerer Name stellt den UniFi-Namen her", T(".full h2") == "Spiele-PC", T(".full h2"))
    g.locator(".full .row[data-go^=a]").first.click(); W(700); ok("Weiter zum Anbieter", full() == 2); g.go_back(); W(300); ok("Zurück führt zum Gerät", full() == 1); g.locator(".full [data-alle]").click(); W(1500); ok("Alle Verbindungen des Geräts", full() == 0 and T("#ttl") == "Verbindungen" and "Fernseher" not in T("#cl") and g.locator("#cl [data-c]").count() > 5)
    g.fill("#q-conn", "kamera irland"); W(1800); t = T("#cl"); ok("Suche nach Gerät und Land", "Kamera Garten" in t and "Irland" in t and "USA" not in t, t[:80]); g.fill("#q-conn", "steam -spiele"); W(1800); ok("Bekannter Name findet den Anbieter, Minus schließt aus", "Steam" in T("#cl") and "Spiele-PC" not in T("#cl")); g.fill("#q-conn", "russland"); W(1800); ok("Zugriffe von außen sind gekennzeichnet", "von außen" in T("#cl")); g.fill("#q-conn", "usa"); W(1800); ok("Suche nach USA", "USA" in T("#cl") and "Irland" not in T("#cl")); g.fill("#q-conn", "gibtesnicht"); W(2500); ok("Leere Suche wird erklärt", "Keine Verbindung" in T("#cl"))
    g.click(".sbox [data-leer]"); W(1500); c = g.locator("#cl [data-c]").count(); g.locator("[data-mehrc]").click(); W(1500); ok("Ältere laden", g.locator("#cl [data-c]").count() > c); shot("verlauf"); g.locator("#cl [data-c]").first.click(); W(300); ok("Verbindung im Detail", "Dienst" in T(".dlg")); g.keyboard.press("Escape"); W(300)
    nav("dev"); a = g.locator("#li .row").count(); g.click("[data-net=IoT]"); W(200); b2 = g.locator("#li .row").count(); ok("Netz-Filter", 0 < b2 < a, (a, b2)); g.click("[data-net=IoT]"); W(150); q = g.locator("[data-net=IoT]").bounding_box(); g.mouse.move(q["x"] + 20, q["y"] + 15); g.mouse.down(); W(500); g.mouse.up(); W(200); ok("Langes Drücken schließt aus", "no" in g.get_attribute("[data-net=IoT]", "class") and g.locator("#li .row").count() == a - b2, (g.get_attribute("[data-net=IoT]", "class"), g.locator("#li .row").count())); g.click("[data-net=IoT]"); g.fill("#q-dev", "kamera"); W(150); ok("Gerätesuche", g.locator("#li .row").count() == 1); g.click(".sbox [data-leer]"); shot("geraete")
    nav("ziel"); ok("Anbieterliste", g.locator("#li .row").count() > 5); g.click("[data-zt=l]"); W(150); ok("Länderliste", "Deutschland" in T("#li")); shot("ziele"); g.click("#rng [data-rg='0']"); W(600)
    for t in ("start", "dev", "ziel", "conn", "more"): nav(t); ok(f"Nichts ragt heraus: {t}", breit() <= 0, breit())
    for m in ("namen", "speicher", "darst", "konto", "geraete", "icon", "neu", "hilfe"): g.click(f"main [data-mehr={m}]"); W(500); ok(f"Mehr: {m}", full() == 1); g.go_back(); W(350)
    g.go_back(); W(400); ok("Zurück führt zur Startseite", T("#ttl") == "Netflow"); g.go_back(); W(300); ok("Hinweis vor dem Beenden", "Nochmal" in toast(), toast())
    g.reload(); W(300); ok("Neustart zeigt sofort Daten aus dem Gerät", g.locator("main .row").count() > 3); W(900)
    x.set_offline(True); nav("dev"); g.click("#rng [data-rg='1']"); W(500); ok("Offline wird angezeigt", g.locator("#off:visible").count() == 1); x.set_offline(False); W(300)
    ok("Keine Fehler in der Konsole", not er, er[:3]); x.close()
try:
    for _ in range(80):
        try: urllib.request.urlopen(B + "/api/health"); break
        except OSError: time.sleep(.1)
    for p in ("daten", "live", "verbindungen", "verbindung", "speicher"):
        try: urllib.request.urlopen(f"{B}/api/{p}"); c = 200
        except urllib.error.HTTPError as e: c = e.code
        ok(f"Ohne Anmeldung gesperrt: {p}", c == 401, c)
    with sync_playwright() as pw: br = pw.chromium.launch(); lauf(br, "handy", 390, 844, "light", True); lauf(br, "pc", 1280, 900, "dark", False)
finally:
    for s in srv: s.kill()
print(f"\n{len(fails)} Fehler" if fails else "\nAlles grün"); sys.exit(bool(fails))
