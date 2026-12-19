"""Exercise the built Next page against isolated, signed receipt fixtures."""
import copy
import json
import os
import shutil
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect
from collector_dashboard_browser import check_dashboards

origin = "http://127.0.0.1:3087"
fixtures = json.loads(Path(os.environ["RAVEN_RECEIPT_FIXTURES"]).read_text())
campaign = fixtures["advisory"]["campaignId"]
endpoint = "/api/collabs/proofs/" + campaign

with sync_playwright() as pw:
    chrome = shutil.which("google-chrome") or shutil.which("chromium")
    browser = pw.chromium.launch(executable_path=chrome, headless=True)
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    def intercept(route):
        url = urlsplit(route.request.url)
        if url.netloc != "127.0.0.1:3087":
            route.abort()
        elif url.path == endpoint:
            route.fulfill(json={"success": True, "data": receipt})
        elif url.path == "/api/collabs/partner/inbox":
            route.fulfill(json={"success": True, "data": [{
                "id": campaign, "projectId": campaign, "state": "PROPOSED", "gtd": 2, "fcfs": 1,
                "workspace": {"project": {"name": "Partner fixture"}}, "communityName": "Test community",
                "termsHash": "a"*64, "campaignPolicy": "raven-protected-v1",
                "collectorTerms": {"opensAt": fixtures["advisory"]["opensAt"], "policyHash": "b"*64,
                                   "config": {"policy": {"requireHumanityProof": True}}}
            }]})
        elif url.path.startswith("/api/"):
            route.fulfill(status=404, json={"success": False})
        else:
            route.continue_()

    page.route("**/*", intercept)
    for kind in ("legacy", "advisory", "frozen", "tampered"):
        receipt = copy.deepcopy(fixtures["advisory" if kind == "tampered" else kind])
        if kind == "tampered":
            receipt["snapshot"]["collectorCommitment"]["evidenceCommitment"] = "0" * 64
        page.goto(origin + "/collabs/proofs/" + campaign, wait_until="domcontentloaded")
        expect(page.get_by_role("heading", name="Public draw receipt")).to_be_visible()
        expect(page.get_by_text("Collector review · advisory only")).to_have_count(0 if kind == "legacy" else 1)
        status = page.locator('p[role="status"]')
        if kind == "frozen":
            page.get_by_role("button", name="Check hashes locally").click()
            expect(status).to_contain_text("Snapshot hashes match")
        else:
            button = page.get_by_role("button", name="Verify draw locally")
            if kind != "tampered":
                button.click()
                expect(status).to_contain_text("independently obtained witness key")
            page.get_by_placeholder("64 hex characters", exact=False).fill(fixtures["key"])
            button.click()
            expect(status).to_contain_text("Verification failed" if kind == "tampered" else "original ranking verified")
            if kind != "tampered":
                expect(status).to_contain_text("private exclusions remain unverified")
        print("Passed public receipt browser case", kind)
    page.goto(origin + "/collabs/partner")
    expect(page.get_by_text("Advisory preview only")).to_be_visible()
    expect(page.get_by_text("Humanity proof requested", exact=False)).to_be_visible()
    expect(page.get_by_text("Policy hash " + "b"*64)).to_be_visible()
    print("Passed partner schedule disclosure")
    page.goto(origin + "/raffles/" + campaign + "/winners?google=connected&error=fixture&keep=yes#list")
    expect(page).to_have_url(origin + "/raffles/" + campaign + "/winners?keep=yes#list")
    print("Passed callback cleanup on failed winners load")
    check_dashboards(browser, origin)
    browser.close()
    assert not errors, errors
