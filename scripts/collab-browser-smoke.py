"""CI-only browser test using actual Next/Express/PostgreSQL and fixture JWTs.
Discord OAuth, real wallet providers, beacon, and mint transactions are NOT tested.
"""
import json
import os
import re
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

BASE = "http://127.0.0.1:3000"
assert os.environ.get("RAVEN_COLLAB_TEST_DB") == "disposable-browser-ci"
fixture = json.loads(Path(os.environ["RAVEN_BROWSER_FIXTURE_FILE"]).read_text())
output = Path(os.environ.get("RAVEN_BROWSER_OUTPUT", "browser-smoke-output"))
output.mkdir(parents=True, exist_ok=True)
project = fixture["projectId"]

with sync_playwright() as p:
    browser = p.chromium.launch()
    errors = []

    def context(role, width=1440, height=1000, admin_cookie=True):
        ctx = browser.new_context(viewport={"width": width, "height": height})
        # Keep the test completely local (including third-party artwork).
        ctx.route("**/*", lambda route: route.continue_() if urlsplit(route.request.url).hostname in ("127.0.0.1", "localhost") else route.abort())
        if role:
            key = "raven_admin_token" if role in ("admin", "pendingAdmin") else "raven_token"
            # The Next proxy checks the HttpOnly cookie before any page JS runs.
            # Match the real admin-login session shape in disposable CI only.
            if key == "raven_admin_token" and admin_cookie:
                ctx.add_cookies([{"name": key, "value": fixture[role], "url": BASE, "httpOnly": True, "sameSite": "Lax", "secure": False}])
            ctx.add_init_script(script=f"localStorage.setItem({json.dumps(key)}, {json.dumps(fixture[role])});")
        page = ctx.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("dialog", lambda dialog: dialog.accept())
        return ctx, page

    def visit(page, path, heading):
        response = page.goto(BASE + path, wait_until="domcontentloaded")
        assert response and response.ok, path
        expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible(timeout=20000)
        if not path.startswith("/admin"):
            expect(page.get_by_role("navigation", name="Primary navigation", exact=True)).to_have_count(1)
            expect(page.locator("footer.ro-footer")).to_have_count(1)

    def admin_diagnostics(page, label):
        # Never emit token values, cookies, request headers or full query strings.
        try:
            print("Admin diagnostic:", json.dumps({
                "label": label,
                "path": urlsplit(page.url).path,
                "title": page.title(),
                "headings": page.locator("h1, h2, [role=heading]").all_text_contents()[:12],
                "has_admin_cookie": any(c["name"] == "raven_admin_token" for c in page.context.cookies(BASE)),
                "browser_overview_status": page.evaluate("""async () => {
                    try { return (await fetch('/api/admin/overview', {credentials:'include',cache:'no-store'})).status; }
                    catch { return 'network error'; }
                }""")
            }), flush=True)
            page.screenshot(path=str(output / ("admin-" + label + ".png")), full_page=True, timeout=10000)
        except Exception as error:
            print("Admin diagnostics unavailable:", type(error).__name__, flush=True)

    def api(ctx, path, role=None, method="GET", data=None):
        headers = {"Authorization": "Bearer " + fixture[role]} if role else {}
        return ctx.request.fetch(BASE + "/api" + path, method=method, headers=headers, data=data)

    desktop_guest, desktop_page = context(None)
    visit(desktop_page, "/", "NFT raffles and whitelist collaborations")
    expect(desktop_page.get_by_role("heading", name="Whitelist collaborations", exact=True)).to_be_visible()
    expect(desktop_page.get_by_role("link", name="Open founder workspace", exact=False)).to_be_visible()
    desktop_page.screenshot(path=str(output / "desktop-raven-2-home.png"), full_page=True)
    assert desktop_page.locator(".ro-oracle-art, .ro-ticker, .ro-motion-toolbar, .ui-culture-section, .re-margin-note").count() == 0
    expect(desktop_page.get_by_role("link", name="Browse raffles", exact=True)).to_be_visible()
    expect(desktop_page.locator("h1.re-merged-title em")).to_have_text("whitelist collaborations")
    expect(desktop_page.locator(".re-merged-note")).to_be_visible()
    expect(desktop_page.locator(".re-merged-spread .re-feature-main")).to_be_visible()
    expect(desktop_page.locator(".re-merged-index a")).to_have_count(3)
    expect(desktop_page.get_by_role("link", name="Create a project", exact=True).first).to_be_visible()
    assert desktop_page.locator("#raven-product-hub").evaluate("(el) => !!(el.compareDocumentPosition(document.querySelector('#project-discovery')) & Node.DOCUMENT_POSITION_FOLLOWING)")
    assert desktop_page.locator("#raffle-discovery").evaluate("(el) => !!(el.compareDocumentPosition(document.querySelector('#raven-product-hub')) & Node.DOCUMENT_POSITION_FOLLOWING)")
    assert desktop_page.get_by_text("Phantom Nest", exact=False).count() == 0
    desktop_page.emulate_media(reduced_motion="reduce")
    expect(desktop_page.get_by_role("heading", name="NFT raffles and whitelist collaborations", exact=True)).to_be_visible()
    desktop_page.get_by_role("button", name="Toggle color theme").click()
    expect(desktop_page.locator("html")).to_have_attribute("data-theme", "light")
    desktop_page.screenshot(path=str(output / "desktop-raven-editorial-light.png"), full_page=True)
    # Public shell/theme coverage: verify the actual routes, not only the homepage.
    for route in ("/collabs", "/collabs/marketplace", "/collabs/intelligence", "/collabs/workspace", "/collabs/partner", "/collabs/campaigns", "/collabs/my-registrations", "/raffles", "/projects", "/how-it-works", "/docs", "/alpha", "/faq", "/terms", "/privacy", "/contact", "/login"):
        response = desktop_page.goto(BASE + route, wait_until="domcontentloaded")
        assert response and response.ok, route
        print("Checking shared chrome:", route, flush=True)
        expect(desktop_page.get_by_role("navigation", name="Primary navigation", exact=True)).to_have_count(1)
        expect(desktop_page.get_by_role("navigation", name="Primary navigation", exact=True)).to_be_visible()
        expect(desktop_page.locator("footer.ro-footer")).to_have_count(1)
        expect(desktop_page.locator(".ro-header .ui-wordmark")).to_be_visible()
        assert desktop_page.locator(".ro-header img").count() == 0, route
        assert desktop_page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--ui-bg').trim()") in ("#10100f", "#f5f3eb"), route
    desktop_page.goto(BASE + "/admin/login", wait_until="domcontentloaded")
    expect(desktop_page.locator(".ui-auth-brand .ui-wordmark")).to_be_visible()
    expect(desktop_page.get_by_label("Email", exact=True)).to_be_visible()
    expect(desktop_page.get_by_label("Password", exact=True)).to_be_visible()
    desktop_page.screenshot(path=str(output / "desktop-editorial-admin-login.png"), full_page=True)
    desktop_page.goto(BASE + "/raven-nonexistent-test-route", wait_until="domcontentloaded")
    expect(desktop_page.get_by_role("heading", name="That page doesn't exist.")).to_be_visible()
    # Computed browser colors, not token declarations, must meet WCAG AA in both themes.
    def assert_primary_contrast(locator, label):
        expect(locator).to_be_visible()
        def measure(state):
            result = locator.evaluate("""el => {
                const style = getComputedStyle(el);
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 1;
                const ctx = canvas.getContext('2d');
                const rgb = value => {
                    ctx.clearRect(0,0,1,1); ctx.fillStyle = value; ctx.fillRect(0,0,1,1);
                    return Array.from(ctx.getImageData(0,0,1,1).data);
                };
                const lum = c => c.slice(0,3).map(x => x/255).map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4)
                    .reduce((sum,x,i) => sum+x*[.2126,.7152,.0722][i],0);
                const fg = rgb(style.color), bg = rgb(style.backgroundColor);
                const a = lum(fg), b = lum(bg);
                return {fg, bg, image:style.backgroundImage, ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
            }""")
            assert result["fg"][3] == result["bg"][3] == 255 and result["image"] == "none" and result["ratio"] >= 4.5, (label, state, result)
        measure("default")
        locator.hover()
        measure("hover")
        locator.focus()
        measure("focus")
        locator.evaluate("el => el.blur()")
        contrast_page.mouse.move(0, 0)

    for theme in ("dark", "light"):
        contrast_ctx, contrast_page = context(None)
        contrast_ctx.add_init_script(script=f"localStorage.setItem('raven_theme', {json.dumps(theme)});")
        contrast_page.emulate_media(reduced_motion="reduce")
        for path, controls in (
            ("/admin/login", [("button", re.compile(r"Sign in|Login to Admin Panel", re.I))]),
            ("/raven-nonexistent-test-route", [("link", re.compile(r"Return to Discover|Browse raffles", re.I))]),
            ("/raffles", [("link", "Whitelist campaigns"), ("button", "All")]),
        ):
            contrast_page.goto(BASE + path, wait_until="domcontentloaded")
            expect(contrast_page.locator("html")).to_have_attribute("data-theme", theme)
            for role, name in controls:
                assert_primary_contrast(contrast_page.get_by_role(role, name=name, exact=isinstance(name, str)), (theme, path, str(name)))
        contrast_ctx.close()
    desktop_guest.close()
    guest, page = context(None, 390, 844)
    visit(page, "/", "NFT raffles and whitelist collaborations")
    expect(page.get_by_role("heading", name="Whitelist collaborations", exact=True)).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    page.screenshot(path=str(output / "mobile-raven-2-home.png"), full_page=True)
    visit(page, "/collabs", "Whitelist collaborations")
    expect(page.get_by_role("navigation", name="Collaboration navigation")).to_be_visible()
    assert api(guest, "/health").json()["database"] == "connected"
    assert api(guest, "/collabs/workspaces").status == 401
    assert api(guest, "/admin/collabs/readiness").status == 401
    page.screenshot(path=str(output / "mobile-overview.png"), full_page=True)
    guest.close()

    founder, page = context("founder")
    visit(page, "/collabs/workspace", "Collaboration workspace")
    expect(page.get_by_role("heading", name="Allocation budgets")).to_be_visible(timeout=20000)
    form = page.locator("form").filter(has=page.get_by_role("button", name="Publish offer"))
    form.get_by_label("GTD spots").fill("20")
    form.get_by_label("FCFS spots").fill("30")
    form.get_by_role("button", name="Publish offer").click()
    expect(page.get_by_role("button", name="Close offer")).to_be_visible(timeout=20000)
    page.screenshot(path=str(output / "desktop-founder.png"), full_page=True)

    visit(page, "/collabs/intelligence", "Community directory")
    expect(page.get_by_role("heading", name="Raven Test Community")).to_be_visible(timeout=20000)
    page.get_by_role("button", name="Prepare draft").click()
    expect(page.get_by_role("heading", name="Review template draft")).to_be_visible(timeout=20000)
    expect(page.locator("textarea")).to_have_value(re.compile("20 GTD and 30 FCFS"))
    page.screenshot(path=str(output / "desktop-intelligence.png"), full_page=True)

    partner, partner_page = context("partner", 390, 844)
    visit(partner_page, "/collabs/marketplace", "Collaboration marketplace")
    expect(partner_page.get_by_role("button", name="Apply for collaboration")).to_be_enabled(timeout=20000)
    partner_page.get_by_role("button", name="Apply for collaboration").click()
    expect(partner_page.get_by_text("Application recorded.", exact=False)).to_be_visible(timeout=20000)
    visit(partner_page, "/collabs/partner", "Community inbox")
    expect(partner_page.get_by_role("button", name="Accept exact terms")).to_be_visible(timeout=20000)
    partner_page.get_by_role("button", name="Accept exact terms").click()
    expect(partner_page.get_by_text("Terms accepted.", exact=False)).to_be_visible(timeout=20000)
    page.screenshot(path=str(output / "desktop-draft.png"), full_page=True)
    partner_page.screenshot(path=str(output / "mobile-partner.png"), full_page=True)

    cm, cm_page = context("cm")
    visit(cm_page, "/collabs/workspace", "Collaboration workspace")
    expect(cm_page.get_by_text("Partner accepted exact terms")).to_be_visible(timeout=20000)
    assert cm_page.get_by_role("button", name="Reserve budget").count() == 0
    workspace = api(cm, "/collabs/workspaces/" + project, "cm").json()["data"]
    agreement = workspace["agreements"][0]["id"]
    denial = api(cm, "/collabs/workspaces/" + project + "/proposals/" + agreement + "/decision", "cm", "POST", {"decision": "RESERVE"})
    assert denial.status == 403
    assert denial.json()["code"] == "COLLAB_FORBIDDEN"
    assert api(cm, "/admin/collabs/readiness", "cm").status == 401

    visit(page, "/collabs/workspace", "Collaboration workspace")
    page.get_by_role("button", name="Reserve budget").click(timeout=20000)
    expect(page.get_by_role("link", name="Whitelist campaign", exact=True)).to_be_visible(timeout=20000)
    current = api(founder, "/collabs/workspaces/" + project, "founder").json()["data"]
    pools = {row["tier"]: row for row in current["pools"]}
    assert pools["GTD"]["reserved"] == 20 and pools["FCFS"]["reserved"] == 30
    campaign = current["agreements"][0]["campaign"]["id"]
    receipt = api(founder, "/collabs/proofs/" + campaign).json()["data"]
    assert receipt["stage"] == "REGISTRATION_OPEN" and not receipt["awardsEnabled"]

    participant, participant_page = context("participant", 390, 844)
    visit(participant_page, "/collabs/my-registrations", "My registrations")
    expect(participant_page.get_by_text("No matching registrations.")).to_be_visible(timeout=20000)
    visit(participant_page, "/collabs/campaigns/" + campaign, "Whitelist campaign")
    expect(participant_page.get_by_role("button", name="Verify Discord and register")).to_be_visible(timeout=20000)
    visit(participant_page, "/collabs/proofs/" + campaign, "Public draw receipt")
    expect(participant_page.get_by_text("Registration open", exact=True)).to_be_visible(timeout=20000)
    participant_page.screenshot(path=str(output / "mobile-receipt.png"), full_page=True)
    # Toggle the theme and check the persisted document theme.
    participant_page.get_by_role("button", name="Toggle color theme").click()
    expect(participant_page.locator("html")).to_have_attribute("data-theme", "light")
    participant_page.screenshot(path=str(output / "mobile-receipt-light.png"), full_page=True)

    admin, admin_page = context("admin")
    readiness = api(admin, "/admin/collabs/readiness", "admin")
    assert readiness.ok
    data = readiness.json()["data"]
    assert not data["productionReady"] and not data["liveServicesVerified"]
    assert data["counts"]["activeCampaigns"] == 1
    assert data["config"]["planning"] and not data["config"]["settlement"]
    # Readiness alone is insufficient: the moderation portal separately requires approval.
    overview = api(admin, "/admin/overview", "admin")
    assert overview.status == 200, ("approved admin overview", overview.status)
    assert overview.json()["success"]
    projects_response = api(admin, "/admin/projects?status=SUBMITTED", "admin")
    assert projects_response.status == 200, ("approved admin projects", projects_response.status)
    # Missing cookie must fail at the server-side route gate, even with localStorage.
    no_cookie, no_cookie_page = context("admin", admin_cookie=False)
    try:
        no_cookie_page.goto(BASE + "/admin", wait_until="domcontentloaded")
        expect(no_cookie_page).to_have_url(re.compile(r"/admin/login$"), timeout=20000)
        expect(no_cookie_page.get_by_role("heading", name="Admin Panel", exact=True)).to_be_visible()
    except Exception:
        admin_diagnostics(no_cookie_page, "missing-cookie-failure")
        raise
    finally:
        no_cookie.close()

    # An unapproved admin has a real cookie and reaches the client approval gate.
    pending_admin, pending_page = context("pendingAdmin")
    try:
        assert api(pending_admin, "/admin/overview", "pendingAdmin").status == 403
        assert pending_admin.request.get(BASE + "/api/admin/overview").status == 403
        pending_page.goto(BASE + "/admin", wait_until="domcontentloaded")
        expect(pending_page).to_have_url(re.compile(r"/admin/login$"), timeout=20000)
        expect(pending_page.get_by_role("heading", name="Admin Panel", exact=True)).to_be_visible()
        assert pending_page.get_by_role("heading", name="Moderation center.", exact=True).count() == 0
    except Exception:
        admin_diagnostics(pending_page, "pending-approval-failure")
        raise
    finally:
        pending_admin.close()

    # Verify both cookie-only API access and the actual protected browser route.
    try:
        assert admin.request.get(BASE + "/api/admin/overview").status == 200
        visit(admin_page, "/admin", "Moderation center.")
        expect(admin_page).to_have_url(BASE + "/admin")
        assert admin_page.evaluate("""async () => (await fetch('/api/admin/overview', {credentials:'include',cache:'no-store'})).status""") == 200
        expect(admin_page.locator(".admin-shell .ui-wordmark")).to_be_visible()
        admin_page.get_by_role("button", name="Toggle color theme").click()
        expect(admin_page.locator("html")).to_have_attribute("data-theme", "light")
        admin_page.screenshot(path=str(output / "desktop-editorial-admin-light.png"), full_page=True)
    except Exception:
        admin_diagnostics(admin_page, "approved-session-failure")
        raise
    # Existing legacy home API must still work.
    assert api(founder, "/home").ok
    for ctx in (founder, partner, cm, participant, admin):
        ctx.close()
    browser.close()
    assert not errors, errors
print("Browser workflow passed: real HTTP/auth/DB, founder offer, partner application/acceptance, CM denial, reservation, receipt, mobile theme.")
