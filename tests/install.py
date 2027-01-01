"""Ablauftest Installationshinweis (install.js, in allen Apps identisch, Test ebenso). Aufruf: python3 tests/install.py   SHOT=<Ordner> legt Bilder ab."""
import json, os, re, socket, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SHOT = os.environ.get("SHOT"); PW = "testtest12"; D = tempfile.mkdtemp(); fails = []
pub = "static" if os.path.isdir(ROOT + "/static") else "public"; APP = re.search(r'install\.js[^>]*data-name="(\w+)"', open(f"{ROOT}/{pub}/index.html", encoding="utf-8").read())[1]
s = socket.socket(); s.bind(("127.0.0.1", 0)); PORT = str(s.getsockname()[1]); s.close(); B = "http://127.0.0.1:" + PORT
ENV = dict(os.environ, PORT=PORT, DATA_DIR=D, HB_DATA=D, HB_KEY="ab" * 32, TZ="Europe/Berlin", NO_JOBS="1", ADMIN_PASSWORD=PW, LINN_PASSWORD=PW, NINA_PASSWORD=PW, OFF_ENABLED="0", APP_PASSWORD="altpasswort", SYSLOG_PORT="0", PYTHONDONTWRITEBYTECODE="1")
if APP == "Docs":
    for k in ("STATE_DIR", "NAS_ROOT", "RW_ROOT"): ENV[k] = f"{D}/{k}"; os.makedirs(ENV[k])
    os.makedirs(ENV["NAS_ROOT"] + "/eins/Scan")
CMD = [sys.executable, "app.py"] if APP == "Docs" else ["node", "--no-warnings", next(f for f in ("server/main.js", "server/server.js", "server/index.js") if os.path.exists(f"{ROOT}/{f}"))]
konto = lambda *a, **k: subprocess.run(["node", "--no-warnings", "server/konto.js", "passwort", *a], cwd=ROOT, env=ENV, text=True, capture_output=True, **k)
if APP in ("Arbeitszeit", "Netflow"): konto("Linn", input=PW + "\n")
log = open(D + "/log.txt", "w"); srv = subprocess.Popen(CMD, cwd=ROOT, env=ENV, stdout=log, stderr=subprocess.STDOUT)
def ok(n, c, i=""):
    print(("ok      " if c else "FEHLER  ") + n + (f"  [{i}]" if not c and i != "" else "")); c or fails.append(n)
EVT = "()=>{const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=()=>{window.GEFRAGT=1;return Promise.resolve()};e.userChoice=Promise.resolve({outcome:'dismissed'});dispatchEvent(e);return e.defaultPrevented}"
MESS = """()=>{const k=document.querySelector('.inst:not([hidden])');if(!k)return null;const r=k.getBoundingClientRect(),n=[...document.querySelectorAll('nav.bottom,#nav,#bnav,#app>nav')].find(x=>x.getClientRects().length),q=n&&n.getBoundingClientRect();
  const frei=[...k.querySelectorAll('button')].every(b=>{const c=b.getBoundingClientRect();return b.contains(document.elementFromPoint(c.left+c.width/2,c.top+c.height/2))});return{frei,drin:r.left>=0&&r.right<=innerWidth&&r.top>0&&r.bottom<=innerHeight,ueber:!q||q.top<innerHeight/2||r.bottom<=q.top,h:r.height}}"""
try:
    for _ in range(100):
        try: urllib.request.urlopen(B + "/api/health"); break
        except OSError: time.sleep(.1)
    if APP == "Tasting": konto("Linn", PW)
    pw_ = re.search(r"Startpasswort für linn: (\S+)", open(D + "/log.txt", encoding="utf-8").read()) if APP == "Haushaltsbuch" else None; P = pw_[1] if pw_ else PW
    with sync_playwright() as p:
        b = p.chromium.launch()
        for name, w, handy in (("handy", 390, True), ("pc", 1400, False)):
            x = b.new_context(viewport={"width": w, "height": 844}, has_touch=handy, is_mobile=handy, locale="de-DE", timezone_id="Europe/Berlin", service_workers="block"); g = x.new_page(); er = []; W = g.wait_for_timeout
            g.on("pageerror", lambda e: er.append(str(e))); post = lambda u, d: x.request.post(B + u, data=json.dumps(d), headers={"Content-Type": "application/json", "X-HB": "1"})
            print(f"--- {APP} {name}"); g.goto(B); W(900)
            ok("Chrome-Vorschlag wird unterdrückt", g.evaluate(EVT)); W(600); ok("Vor dem Anmelden kein Hinweis", g.evaluate(MESS) is None)
            if APP == "Docs":
                post("/api/auth/setup", {"name": "Test", "pw": PW, "pw2": PW}); post("/api/auth/login", {"name": "Test", "pw": PW}); post("/api/eingang/settings", {"scan_dir": ENV["NAS_ROOT"] + "/eins/Scan", "targets": [ENV["NAS_ROOT"] + "/eins"]}); g.evaluate("localStorage.s2t_area=JSON.stringify('search')")
            elif APP in ("Tasting", "Kochbuch"): post("/api/login", {"person": "linn", "password": P})
            else:
                f = g.locator("input:visible:not([type=password])"); f.count() and f.first.fill("linn"); g.locator("input[type=password]").first.fill(P); g.keyboard.press("Enter"); W(1500)
            auf = lambda: (g.goto(B), g.reload(), W(1300), g.evaluate("()=>document.activeElement&&document.activeElement.blur()"), g.evaluate(EVT), W(700))
            auf(); m = g.evaluate(MESS); SHOT and g.screenshot(path=f"{SHOT}/{APP}-{name}.png"); ok("Hinweis erscheint nach dem Anmelden", m is not None)
            ok("Knöpfe frei, im Bild, über der Navigation", bool(m) and m["frei"] and m["drin"] and m["ueber"], m)
            if not m: continue
            ok("Kein seitliches Scrollen", g.evaluate("document.documentElement.scrollWidth-innerWidth") <= 1)
            if handy:
                t = g.locator("nav.bottom:visible > *, #nav:visible > *, #bnav:visible > *, #app>nav:visible > *"); schlecht = []
                for i in range(t.count()):
                    t.nth(i).click(timeout=3000); W(900); m = g.evaluate(MESS); SHOT and g.screenshot(path=f"{SHOT}/{APP}-{name}-{i}.png")
                    if m and not (m["frei"] and m["drin"] and m["ueber"]): schlecht.append((i, m))
                    if APP == "Docs" or not t.nth(i).is_visible(): auf()
                ok("In allen Bereichen verdeckt nichts den Hinweis", not schlecht, schlecht); auf()
                g.evaluate("()=>{const i=document.createElement('input');i.id='tipp';i.style='position:fixed;top:0;left:0';document.body.append(i);setTimeout(()=>i.focus(),200)}"); W(900); ok("Beim Tippen ausgeblendet", g.evaluate(MESS) is None); g.evaluate("()=>tipp.remove()"); W(600)
                g.evaluate("()=>document.documentElement.style.zoom='90%'"); W(600); m = g.evaluate(MESS); ok("Passt bei 90 % Darstellung", bool(m) and m["frei"] and m["ueber"], m)
            g.locator(".inst .nein").click(); W(500); ok("„Nein“ schließt", g.evaluate(MESS) is None); auf(); ok("… und gilt auch nach Neustart", g.evaluate(MESS) is None)
            g.evaluate("()=>dispatchEvent(new Event('appinstalled'))"); auf(); ok("War die App installiert, kommt der Hinweis nach dem Entfernen wieder", g.evaluate(MESS) is not None)
            g.locator(".inst .ja").click(); W(300); ok("„Installieren“ öffnet das Fenster des Browsers", g.evaluate("window.GEFRAGT===1") and g.evaluate(MESS) is None); ok("Keine JS-Fehler", not er, er); x.close()
        b.close()
finally: srv.terminate()
print("FEHLER: " + ", ".join(fails) if fails else "Alle Tests grün"); sys.exit(bool(fails))
