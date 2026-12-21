"""Five isolated roles against the real CI API. Synthetic data only."""
import json
import os
from datetime import datetime, timedelta, timezone
import shutil
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

base = "http://127.0.0.1:3087"
assert os.environ["GITHUB_ACTIONS"] == "true" and os.environ["RAVEN_COLLAB_TEST_DB"] == "disposable-ci"
folder = Path(os.environ["RUNNER_TEMP"])
fixture = json.loads((folder / "raven-collector-ci.json").read_text())
output = folder / "collector-ui"
output.mkdir(mode=0o700, exist_ok=False)
project = fixture["projectId"]
campaign = fixture["campaignId"]
wpath = "/collabs/workspaces/" + project
queue = "/admin/collabs/campaigns/" + campaign + "/collector-appeals"
errors = []


def visit(page, path, title):
    response = page.goto(base + path, wait_until="domcontentloaded")
    assert response and response.ok, path
    expect(page.get_by_role("heading", name=title, exact=True).first).to_be_visible(timeout=15000)
    if not path.startswith("/admin"):
        expect(page.get_by_role("navigation", name="Primary navigation", exact=True)).to_have_count(1)
        expect(page.locator("footer.ro-footer")).to_have_count(1)


def capture(page, name):
    page.evaluate("document.fonts.ready")
    # Reset the scroll after entering form data so sticky navigation sits at the top.
    page.evaluate("window.scrollTo({top: 0, behavior: 'instant'})")
    if page.locator("footer.ro-footer").count():
        assert page.locator("footer.ro-footer").evaluate("""el =>
          Math.abs(el.getBoundingClientRect().width - document.documentElement.clientWidth) < 2 &&
          getComputedStyle(el).opacity === '1'"""), name
    sw, vw = page.evaluate("[document.documentElement.scrollWidth, innerWidth]")
    if sw > vw + 1:
        outside = page.evaluate("""Array.from(document.querySelectorAll("main *")).filter(el =>
          el.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(el=>[el.tagName,el.className])""")
        raise AssertionError((name, sw, vw, outside))
    page.screenshot(path=str(output / f"{name}-{vw}.jpg"), type="jpeg", quality=72, full_page=True, animations="disabled")
    print("Layout passed", name, vw, flush=True)


def api(ctx, path, data=None, status=200):
    r = ctx.request.fetch(base + "/api" + path, method="POST" if data is not None else "GET", data=data,
                          max_redirects=0)
    assert r.status == status, (path, r.status, status)
    body = r.json()
    assert body["success"] == (status == 200)
    return body.get("data") if status == 200 else body.get("code")


with sync_playwright() as pw:
    chrome = shutil.which("google-chrome") or shutil.which("chromium")
    browser = pw.chromium.launch(executable_path=chrome, headless=True)

    def login(role, width, token=None):
        context = browser.new_context(viewport={"width": width, "height": 844 if width == 390 else 1000},
                                      timezone_id="Asia/Kolkata", locale="en-IN", service_workers="block")
        context.route("**/*", lambda route: route.continue_() if urlsplit(route.request.url).netloc == "127.0.0.1:3087" else route.abort())
        key = "raven_admin_token" if role == "reviewer" else "raven_token"
        context.add_cookies([{"name": key, "value": token or fixture[role], "url": base, "httpOnly": True, "sameSite": "Lax"}])
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("dialog", lambda dialog: dialog.accept())
        return context, page

    for i, width in enumerate((1440, 390)):
        founder, f = login("founder", width)
        cm, m = login("cm", width)
        partner, p = login("partner", width)
        reviewer, a = login("reviewer", width)
        collector, c = login("collector", width, fixture["collectors"][i]["token"])
        visit(f, "/", "NFT raffles and whitelist collaborations")
        expect(f.get_by_role("link", name="Open founder workspace", exact=False)).to_be_visible()
        capture(f, "home")
        nav = f.get_by_role("navigation", name="Primary navigation")
        expect(nav.locator("a.ui-nav-item")).to_have_text(["Raffles", "Projects", "Collabs"])
        expect(nav.get_by_role("link", name="My profile")).to_have_attribute("href", "/account")
        expect(nav.get_by_role("link", name="Dashboard")).to_be_visible()
        expect(f.locator(".re-merged-index a")).to_have_count(3)
        assert nav.evaluate("n => Array.from(n.querySelectorAll('a')).every(a => a.getBoundingClientRect().right <= innerWidth + 1)")
        footer = f.locator("footer.ro-footer")
        expect(footer.locator('a[href="/docs"]')).to_be_hidden()
        footer.locator("summary").press("Enter")
        for route in ("/docs", "/faq", "/alpha", "/dashboard/creator", "/admin/login", "/admin/collab-readiness"):
            expect(footer.locator(f'a[href="{route}"]')).to_be_visible()
        capture(f, "more-links")
        visit(f, "/dashboard", "My raffles")
        expect(f.locator('main a[href="/collabs/my-registrations"]')).to_be_visible()
        expect(f.locator('main a[href="/dashboard/creator"]')).to_be_hidden()
        capture(f, "dashboard")
        f.locator("main details summary").click()
        expect(f.locator('main a[href="/dashboard/creator"]')).to_be_visible()
        expect(f.locator('main a[href="/projects/new"]')).to_be_visible()
        capture(f, "dashboard-projects")
        visit(f, "/collabs", "Whitelist collaborations")
        expect(f.get_by_role("link", name="Collector eligibility", exact=False).first).to_be_visible()
        capture(f, "collabs")
        tools = f.get_by_role("navigation", name="Collaboration navigation")
        for label, links in (
            ("Projects", ["workspace", "intelligence", "eligibility/founder"]),
            ("Communities", ["marketplace", "partner"]),
            ("Collectors", ["campaigns", "my-registrations", "eligibility"]),
        ):
            tab = tools.get_by_role("link", name=label, exact=True)
            tab.click()
            expect(tab).to_have_attribute("aria-current", "page")
            expect(tools.locator('a[href^="/collabs/"]')).to_have_count(len(links))
            for link in links:
                expect(tools.locator(f'a[href="/collabs/{link}"]')).to_be_visible()
            capture(f, "collabs-" + label.lower())
        f.locator("main summary").click()
        expect(f.get_by_role("heading", name="Set the budget")).to_be_visible()
        visit(f, "/collabs/eligibility/founder", "Plan a preview")
        f.get_by_label("Verified community").select_option(fixture["communityId"])
        f.get_by_label("GTD spots").fill("2")
        f.get_by_label("FCFS spots").fill("3")
        f.locator('input[type="datetime-local"]').fill(f"2090-05-2{i}T14:00")
        f.get_by_role("checkbox", name="Request humanity proof", exact=False).check()
        expect(f.get_by_text("https://example.org", exact=True)).to_be_visible()
        capture(f, "founder")
        f.get_by_role("button", name="Propose preview").click()
        expect(f.get_by_text("Proposal sent.", exact=False)).to_be_visible(timeout=12000)
        workspace = api(founder, wpath)
        proposed = [row for row in workspace["agreements"] if row["state"] == "PROPOSED"]
        assert len(proposed) == 1
        deal = proposed[0]["id"]
        visit(m, "/collabs/eligibility/founder", "No founder projects")
        expect(m.get_by_role("button", name="Propose preview")).to_have_count(0)
        capture(m, "cm")
        assert api(cm, wpath + "/proposals/" + deal + "/decision", {"decision": "RESERVE"}, 403) == "COLLAB_FORBIDDEN"
        api(cm, queue, status=401)
        visit(p, "/collabs/partner", "Community inbox")
        accept = p.get_by_role("button", name="Accept exact terms")
        expect(accept).to_have_count(1)
        expect(p.get_by_text("Policy hash " + proposed[0]["collectorTerms"]["policyHash"]).first).to_be_visible()
        capture(p, "partner")
        accept.click()
        expect(p.get_by_text("Terms accepted.", exact=False)).to_be_visible()
        f.get_by_role("button", name="Refresh records").click()
        f.get_by_role("button", name="Reserve preview and lock policy").click()
        expect(f.get_by_text("Preview reserved.", exact=False)).to_be_visible()
        locked = next(row for row in api(founder, wpath)["agreements"] if row["id"] == deal)
        assert locked["state"] == "RESERVED" and locked["campaign"]["collectorEligibilityPolicy"]["lockedAt"]
        assert locked["collectorTerms"]["policyHash"] == locked["campaign"]["collectorEligibilityPolicy"]["policyHash"]
        visit(c, "/collabs/eligibility", "Pending review")
        expect(c.get_by_text("Verified", exact=True)).to_be_visible()
        c.get_by_text("My entry and policy", exact=True).click()
        expect(c.get_by_text(campaign, exact=True)).to_be_visible()
        c.get_by_text("My entry and policy", exact=True).click()
        capture(c, "collector")
        reason = "Disposable review request for this entry."
        c.get_by_role("textbox", name="What should the reviewer check?").fill(reason)
        c.get_by_role("button", name="Submit appeal").click()
        expect(c.get_by_text("Appeal submitted", exact=True)).to_be_visible()
        assert reason not in json.dumps(api(founder, wpath))
        assert reason not in json.dumps(api(cm, wpath))
        api(collector, queue, status=401)
        api(partner, queue, status=401)
        api(founder, queue, status=401)
        m.goto(base + "/admin/collector-appeals")
        expect(m).to_have_url(base + "/admin/login")
        visit(a, "/admin/collab-readiness", "Collab readiness")
        toggle = a.get_by_role("button", name="Toggle administration navigation")
        expect(toggle).to_have_attribute("aria-expanded", "true" if width >= 1024 else "false")
        expect(a.get_by_text("Feature configuration", exact=True)).to_be_visible()
        capture(a, "reviewer")
        appeals = api(reviewer, queue)["appeals"]
        assert len(appeals) == 1 and appeals[0]["entryId"] == fixture["collectors"][i]["entryId"]
        review = queue + "/" + appeals[0]["entryId"] + "/review"
        if width < 1024:
            toggle.click()
        a.get_by_role("link", name="Collector Appeals", exact=False).click()
        expect(a.get_by_role("heading", name="Collector appeals", exact=True)).to_be_visible()
        expect(toggle).to_have_attribute("aria-expanded", "true" if width >= 1024 else "false")
        field = a.get_by_role("textbox", name="Campaign ID", exact=True)
        open_queue = a.get_by_role("button", name="Open queue", exact=True)
        field.fill("invalid")
        expect(open_queue).to_be_disabled()
        field.fill(campaign)
        open_queue.click()
        expect(a.get_by_text(reason, exact=True)).to_be_visible()
        field.fill("")
        expect(a.get_by_text(reason, exact=True)).to_have_count(0)
        field.fill(campaign)
        open_queue.click()
        expect(a.get_by_text("Humanity verification unavailable", exact=True)).to_be_visible()
        confirm = a.get_by_role("button", name="Recheck and close appeal")
        note = a.get_by_role("textbox", name="Explanation for the collector")
        note.fill("short")
        expect(confirm).to_be_disabled()
        rationale = "Rechecked ownership. External evidence remains unavailable."
        note.fill(rationale)
        capture(a, "appeals")
        with a.expect_response(lambda r: r.url == base + "/api" + review and r.request.method == "POST") as action:
            confirm.click()
        assert action.value.request.post_data_json == {"reason": rationale}
        result = action.value.json()["data"]
        expect(a.get_by_text("Review recorded. New advisory result · Pending review", exact=True)).to_be_visible()
        expect(a.get_by_text("No open appeals.", exact=True)).to_be_visible()
        api(reviewer, review, {"reason": rationale}, status=409)
        assert result["decision"]["status"] == "pending_review" and result["enforcementActive"] is False
        assert not api(reviewer, queue)["appeals"]
        c.reload()
        expect(c.get_by_text("Appeal reviewed", exact=True)).to_be_visible()
        expect(c.get_by_text(rationale, exact=False)).to_be_visible()
        print("Real API passed", width, "founder, CM, partner, collector, independent reviewer", flush=True)

        # UI-only fixtures. The disposable API has no Discord credentials or outbound delivery.
        workspace_data = api(cm, wpath)
        assert not workspace_data.get("sitePosts")
        workspace_data["sitePosts"] = True
        m.route(base + "/api" + wpath, lambda route: route.fulfill(json={"success": True, "data": workspace_data}))
        post_api = base + "/api/discord/site-posts/" + project
        m.route(post_api, lambda route: route.fulfill(json={"success": True, "items": [
            {"id": campaign, "kind": "campaign", "title": "Test campaign", "state": "READY"}]}))
        posts = []
        raffle = "a9d8bdcb-b657-48f9-b16c-3b0658622209"
        deadline = datetime.now(timezone.utc) + timedelta(hours=12, minutes=31)
        end = deadline.isoformat(timespec="seconds").replace("+00:00", "Z")
        unix_end = int(deadline.timestamp())
        invite = "https://discord.gg/7NTg7NbB8"
        x_url = "https://x.com/RavenOracle_"

        def post_fixture(route):
            is_raffle = route.request.url == post_api + "/raffle/" + raffle
            assert is_raffle or route.request.url == post_api + "/campaign/" + campaign
            if route.request.method == "POST":
                posts.append(route.request.post_data_json)
                route.fulfill(json={"success": True, "state": "SENT", "media": {"width": 1902, "height": 827, "proxy": True}})
            else:
                destination = "https://staging.ravenoracle.xyz" + ("/raffle/" + raffle if is_raffle else "/collabs/campaigns/" + campaign)
                route.fulfill(json={
                    "success": True, "state": "PREVIEW", "channelName": "giveaways",
                    "roleName": "Verified Raven" if is_raffle else "Test role", "digest": "a" * 64, "endsAt": end,
                    "announcement": "✦  A new omen from the Oracle. Entries are open.",
                    "links": [{"label": "Enter on Raven", "url": destination + "#join"},
                              {"label": "View details", "url": destination}],
                    "requirements": [{"label": "Link X and Discord to your Raven account"},
                                     {"label": "Follow @RavenOracle_ on X", "url": x_url},
                                     {"label": "Join Discord", "url": invite},
                                     {"label": "Submit your wallet address"}] if is_raffle else [
                                     {"label": "Link your Discord account"}, {"label": "Join the verified community"}],
                    "optionalLinks": [] if is_raffle else [{"label": "Raven on X", "url": x_url}, {"label": "Raven Discord", "url": invite}],
                    "embed": {
                        "author": {"name": "Hosted by Raven Studio"},
                        "title": "Nightfall · First flight" if is_raffle else "Raven Studio × Nightfall",
                        "image": {"url": "https://staging.ravenoracle.xyz/omens/" + ("aurora" if width == 1440 else "dawn") + ".jpg"},
                        "footer": {"text": "Raven Oracle  ·  Staging test  ·  No mint rights"},
                        "fields": [{"name": "Description", "value": "Prize: Nightfall print · A limited run of 20 signed prints." if is_raffle else
                                    "Register interest for Nightfall. Registration does not guarantee a spot.", "inline": False},
                                   {"name": "Type", "value": "Raffle" if is_raffle else "Whitelist campaign", "inline": True},
                                   {"name": "Spots", "value": "20" if is_raffle else "20 GTD · 40 FCFS", "inline": True},
                                   {"name": "Network", "value": "Solana", "inline": True},
                                   {"name": "Ends", "value": f"<t:{unix_end}:R> · <t:{unix_end}:f>", "inline": True},
                                   {"name": "Notified role", "value": "<@&123456789012345678>", "inline": True},
                                   {"name": "Requirements", "value": "See requirements", "inline": False}]}})

        m.route(post_api + "/**", post_fixture)
        visit(m, "/collabs/workspace?projectId=" + project, "Collaboration workspace")
        card = m.locator("#discord-post")
        review_button = card.get_by_role("button", name="Preview Discord post")
        review_button.click()
        expect(card.get_by_text("@Test role", exact=True)).to_have_count(2)
        expect(card.get_by_text("#giveaways")).to_be_visible()
        card.get_by_role("button", name="Cancel").click()
        assert not posts
        review_button.click()
        submit = card.get_by_role("button", name="Post to Discord")
        expect(submit).to_be_visible()
        expect(submit).to_be_enabled()
        cover = card.get_by_role("img", name="Giveaway cover")
        assert cover.evaluate("el => el.complete && el.naturalWidth > 0 && el.naturalHeight > 0")
        assert card.locator('a[target="_blank"]').evaluate_all("els => els.map(el => el.href)") == [
            x_url, invite, "https://staging.ravenoracle.xyz/collabs/campaigns/" + campaign + "#join",
            "https://staging.ravenoracle.xyz/collabs/campaigns/" + campaign]
        assert card.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        card.evaluate("el => el.scrollIntoView({behavior:'instant',block:'center'})")
        card.screenshot(path=str(output / f"discord-campaign-{width}.jpg"), type="jpeg", quality=90, animations="disabled")
        submit.click()
        expect(card.get_by_text("Posted to Discord.", exact=False)).to_be_visible()
        expect(card.get_by_text("Image proxy URL returned.", exact=False)).to_be_visible()
        expect(submit).to_have_count(0)
        assert posts == [{"digest": "a" * 64}]
        # The new raffle must be selected even when another item is already open.
        creator_api = base + "/api/projects/" + project
        published = []
        f.route(creator_api + "/manage", lambda route: route.fulfill(json={"success": True, "project": {
            "id": project, "name": "Discord UI rehearsal", "category": "NFT", "status": "APPROVED",
            "sitePosts": True, "raffles": []}}))
        f.route(base + "/api/project-metadata/" + project, lambda route: route.fulfill(json={"success": True, "metadata": {}}))

        def create_fixture(route):
            published.append(route.request.post_data_json["title"])
            route.fulfill(json={"success": True, "sitePosts": True, "raffle": {"id": raffle}})

        f.route(creator_api + "/raffles", create_fixture)
        f.route(post_api + "/**", post_fixture)
        f.route(post_api, lambda route: route.fulfill(json={"success": True, "items": [
            {"id": campaign, "kind": "campaign", "title": "Other launch", "state": "READY"}] + ([
            {"id": raffle, "kind": "raffle", "title": "Staging print", "state": "READY"}] if published else [])}))
        f.goto(base + "/dashboard/projects/" + project, wait_until="domcontentloaded")
        selector = f.locator("#discord-post select")
        expect(selector).to_have_value(campaign)
        f.get_by_placeholder("Raffle title", exact=True).fill("Staging print")
        f.get_by_placeholder("Prize", exact=True).fill("Print")
        dates = f.locator('form input[type="datetime-local"]')
        dates.nth(0).fill("2025-01-01T12:00")
        dates.nth(1).fill("2035-01-01T12:00")
        f.get_by_placeholder("Task title", exact=True).fill("Follow")
        f.get_by_placeholder("X username / post ID / Discord server ID", exact=True).fill("test")
        f.get_by_role("button", name="Publish raffle", exact=True).click()
        expect(selector).to_have_value(raffle)
        expect(f.locator("#discord-post a")).to_have_attribute("href", "/raffle/" + raffle)
        assert published == ["Staging print"] and len(posts) == 1
        panel = f.locator("#discord-post")
        panel.get_by_role("button", name="Preview Discord post").click()
        expect(panel.get_by_role("button", name="Post to Discord")).to_be_enabled()
        expect(panel.get_by_text("Hosted by Raven Studio", exact=True)).to_be_visible()
        expect(panel.get_by_text("Description", exact=True)).to_be_visible()
        expect(panel.get_by_text("Requirements", exact=True)).to_be_visible()
        expect(panel.locator("time")).to_have_attribute("datetime", end)
        assert panel.locator("li a").evaluate_all("els => els.map(el => el.href)") == [x_url, invite]
        assert panel.locator('a[target="_blank"]').evaluate_all("els => els.map(el => el.href)") == [
            x_url, invite, "https://staging.ravenoracle.xyz/raffle/" + raffle + "#join",
            "https://staging.ravenoracle.xyz/raffle/" + raffle]
        assert panel.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        assert panel.locator("li a span").evaluate_all(
            "els => els.length === 2 && els.every(el => getComputedStyle(el).textDecorationLine.includes('underline'))")
        panel.evaluate("el => el.scrollIntoView({behavior:'instant',block:'center'})")
        panel.screenshot(path=str(output / f"discord-preview-{width}.jpg"), type="jpeg", quality=90, animations="disabled")
        panel.get_by_role("button", name="Cancel").click()
        assert len(posts) == 1

        sample = {"id": raffle, "title": "Nightfall", "prizeName": "Print", "prizeQuantity": 30, "winnerCount": 20,
                  "startsAt": "2025-01-01T00:00:00Z", "endsAt": end, "status": "ACTIVE",
                  "chainName": "Solana", "project": {"id": project, "name": "Raven Studio"}, "_count": {"entries": 7}}
        f.route(base + "/api/home", lambda route: route.fulfill(json={"success": True, "raffles": [sample], "projects": []}))
        detail = base + "/api/raffles/" + raffle
        f.route(detail, lambda route: route.fulfill(json={"success": True, "raffle": sample}))
        f.route(detail + "/tasks", lambda route: route.fulfill(json={"success": True, "tasks": []}))
        f.route(detail + "/entries/me", lambda route: route.fulfill(status=404, json={"success": False}))
        for path in ("/", "/raffle/" + raffle, "/raffles/" + raffle):
            f.goto(base + path, wait_until="domcontentloaded")
            facts = f.locator('dl[aria-label="Raffle facts"]')
            expect(facts).to_be_visible(timeout=12000)
            expect(facts.locator("dt")).to_have_text(["Raffle ends in", "Winners", "Blockchain"])
            expect(facts.locator("dd").nth(1)).to_have_text("20")
            expect(facts.locator("dd").nth(2)).to_have_text("Solana")
            assert facts.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
            if path == "/":
                facts.locator("xpath=ancestor::a").screenshot(path=str(output / f"raffle-card-{width}.jpg"), type="jpeg", quality=90)
        # Simulated HTTP boundaries only. Signed callbacks and the real DB run separately.
        sample["entryRules"] = {"joinMode": "DISCORD_VERIFIED_V1", "walletRequired": False}
        attempts = []

        def start_join(route):
            data = route.request.post_data_json
            attempts.append(data)
            if "ticket" not in data:
                assert data["confirm"] is False
                route.fulfill(json={"status": "already", "message": "Already entered. You have one entry."})
                return
            if data["ticket"] == "retry":
                assert data["confirm"] is True
                route.fulfill(json={"status": "auth", "provider": "discord", "message": "Renew Discord.",
                                    "authorizationUrl": base + "/fixture-oauth"})
                return
            assert data["confirm"] is False
            if data["ticket"] == "initial":
                route.fulfill(json={"status": "auth", "provider": "discord", "message": "Sign in with Discord.",
                                    "authorizationUrl": base + "/fixture-oauth"})
            else:
                assert data["ticket"] == "returned"
                route.fulfill(json={"status": "joined", "message": "One entry confirmed."})

        f.route(base + "/api/discord/raffle-join/" + raffle, start_join)
        f.route(base + "/fixture-oauth", lambda route: route.fulfill(status=302, headers={
            "Location": base + "/raffles/" + raffle + "?join=1#intent=returned"}))
        f.goto(base + "/raffles/" + raffle + "?join=1#intent=initial", wait_until="domcontentloaded")
        connect = f.get_by_role("link", name="Continue with Discord", exact=True)
        expect(connect).to_be_visible()
        expect(f.get_by_text("Payout wallet", exact=True)).to_have_count(0)
        connect.click()
        expect(f.get_by_text("One entry confirmed.", exact=True)).to_be_visible(timeout=12000)
        assert [item["ticket"] for item in attempts] == ["initial", "returned"]
        assert urlsplit(f.url).path == "/raffles/" + raffle and "intent=" not in f.url
        capture(f, "verified-discord-return")
        f.reload(wait_until="domcontentloaded")
        expect(f.get_by_text("Already entered. You have one entry.", exact=True)).to_be_visible()
        f.goto(base + "/raffles/" + raffle + "?join=1&retry=1#intent=retry", wait_until="domcontentloaded")
        expect(f.get_by_text("Authorization incomplete.", exact=False)).to_be_visible()
        assert len(attempts) == 3
        f.get_by_role("button", name="Check and join", exact=True).click()
        expect(connect).to_be_visible()
        connect.click()
        expect(f.get_by_text("One entry confirmed.", exact=True)).to_be_visible()
        assert [item.get("ticket") for item in attempts] == ["initial", "returned", None, "retry", "returned"]
        assert urlsplit(f.url).path == "/raffles/" + raffle and "intent=" not in f.url
        print("Discord UI fixture passed", width, "two buttons, linked requirements, cover, receipt, cancel, explicit post and raffle facts", flush=True)
        for context in (collector, reviewer, partner, cm, founder):
            context.close()
    browser.close()
    assert not errors, errors
