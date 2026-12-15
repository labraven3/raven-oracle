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

    def context(role, width=1440, height=1000):
        ctx = browser.new_context(viewport={"width": width, "height": height})
        # Keep the test completely local (including third-party artwork).
        ctx.route("**/*", lambda route: route.continue_() if urlsplit(route.request.url).hostname in ("127.0.0.1", "localhost") else route.abort())
        if role:
            key = "raven_admin_token" if role in ("admin", "pendingAdmin") else "raven_token"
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

    def api(ctx, path, role=None, method="GET", data=None):
        headers = {"Authorization": "Bearer " + fixture[role]} if role else {}
        return ctx.request.fetch(BASE + "/api" + path, method=method, headers=headers, data=data)

    desktop_guest, desktop_page = context(None)
    visit(desktop_page, "/", "A whitelist should not be a favour.")
    expect(desktop_page.get_by_role("heading", name="The collaboration tools.")).to_be_visible()
    expect(desktop_page.get_by_role("link", name="Open founder workspace", exact=False)).to_be_visible()
    desktop_page.screenshot(path=str(output / "desktop-raven-2-home.png"), full_page=True)
    assert desktop_page.locator(".ro-oracle-art, .ro-ticker, .ro-motion-toolbar").count() == 0
    assert desktop_page.get_by_text("Phantom Nest", exact=False).count() == 0
    desktop_page.emulate_media(reduced_motion="reduce")
    expect(desktop_page.get_by_role("heading", name="A whitelist should not be a favour.", exact=True)).to_be_visible()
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
    desktop_guest.close()
    guest, page = context(None, 390, 844)
    visit(page, "/", "A whitelist should not be a favour.")
    expect(page.get_by_role("heading", name="The collaboration tools.")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    page.screenshot(path=str(output / "mobile-raven-2-home.png"), full_page=True)
    visit(page, "/collabs", "Make the agreement. Not a backroom deal.")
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

    visit(page, "/collabs/intelligence", "Find your next partnership.")
    expect(page.get_by_role("heading", name="Raven Test Community")).to_be_visible(timeout=20000)
    page.get_by_role("button", name="Prepare draft").click()
    expect(page.get_by_role("heading", name="Review template draft")).to_be_visible(timeout=20000)
    expect(page.locator("textarea")).to_have_value(re.compile("20 GTD and 30 FCFS"))
    page.screenshot(path=str(output / "desktop-intelligence.png"), full_page=True)

    partner, partner_page = context("partner", 390, 844)
    visit(partner_page, "/collabs/marketplace", "Find your next collaboration.")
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
    expect(page.get_by_role("link", name="Protected campaign", exact=True)).to_be_visible(timeout=20000)
    current = api(founder, "/collabs/workspaces/" + project, "founder").json()["data"]
    pools = {row["tier"]: row for row in current["pools"]}
    assert pools["GTD"]["reserved"] == 20 and pools["FCFS"]["reserved"] == 30
    campaign = current["agreements"][0]["campaign"]["id"]
    receipt = api(founder, "/collabs/proofs/" + campaign).json()["data"]
    assert receipt["stage"] == "REGISTRATION_OPEN" and not receipt["awardsEnabled"]

    participant, participant_page = context("participant", 390, 844)
    visit(participant_page, "/collabs/my-registrations", "My registrations")
    expect(participant_page.get_by_text("No matching registrations.")).to_be_visible(timeout=20000)
    visit(participant_page, "/collabs/campaigns/" + campaign, "Protected campaign")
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
    pending_admin, pending_page = context("pendingAdmin")
    assert api(pending_admin, "/admin/overview", "pendingAdmin").status == 403
    pending_page.goto(BASE + "/admin", wait_until="domcontentloaded")
    expect(pending_page).to_have_url(re.compile(r"/admin/login$"), timeout=20000)
    expect(pending_page.get_by_role("heading", name="Admin Panel", exact=True)).to_be_visible()
    assert pending_page.get_by_role("heading", name="Moderation center.", exact=True).count() == 0
    pending_admin.close()
    visit(admin_page, "/admin", "Moderation center.")
    expect(admin_page.locator(".admin-shell .ui-wordmark")).to_be_visible()
    admin_page.get_by_role("button", name="Toggle color theme").click()
    expect(admin_page.locator("html")).to_have_attribute("data-theme", "light")
    admin_page.screenshot(path=str(output / "desktop-editorial-admin-light.png"), full_page=True)
    # Existing legacy home API must still work.
    assert api(founder, "/home").ok
    for ctx in (founder, partner, cm, participant, admin):
        ctx.close()
    browser.close()
    assert not errors, errors
print("Browser workflow passed: real HTTP/auth/DB, founder offer, partner application/acceptance, CM denial, reservation, receipt, mobile theme.")
