"""Built UI contract checks. All requests except local web assets are intercepted."""
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit
from uuid import uuid4
from playwright.sync_api import expect


def check_dashboards(browser, origin):
    project, campaign, entry, community, agreement = [str(uuid4()) for _ in range(5)]
    policy = "b"*64
    now = datetime.now(timezone.utc)

    def stamp(minutes):
        return (now + timedelta(minutes=minutes)).isoformat(timespec="milliseconds").replace("+00:00", "Z")

    deadline = stamp(60)
    opening = stamp(120)
    signal = {"source": "unconfigured", "version": "none", "state": "unavailable",
              "observedAt": stamp(-1), "expiresAt": stamp(4)}
    assessment = {
        "campaignId": campaign, "entryId": entry, "policyHash": policy, "enforcementActive": False,
        "observedAt": stamp(-1), "expiresAt": stamp(4), "reviewDeadline": deadline, "appeal": None,
        "decision": {"status": "pending_review", "reasons": ["AUTOMATION_REVIEW_REQUIRED"]},
        "evidence": {"humanity": signal, "automationAbuse": signal,
                     "walletOwnership": {**signal, "state": "verified", "source": "protected-wallet-proof"},
                     "duplicateEntry": {**signal, "state": "no_confirmed_abuse"}},
    }
    row = {"entryId": entry, "projectName": "Fixture project", "communityName": "Community A",
           "available": True, "campaignId": campaign, "stage": "WALLET_VERIFIED", "closesAt": deadline,
           "collector": {"policyHash": policy, "canReview": True, "requireHumanityProof": True,
                         "enforcementActive": False, "appeal": None}}
    schedule = {
        "id": agreement, "state": "PROPOSED", "communityName": "Community A", "gtd": 2, "fcfs": 1,
        "acceptance": {"acceptedAt": stamp(-1), "termsHash": "c"*64}, "campaign": None,
        "collectorTerms": {"mode": "ADVISORY", "opensAt": opening, "policyHash": policy,
                           "config": {"policy": {"requireHumanityProof": True}}},
    }
    workspace = {
        "role": "FOUNDER", "collectorPreviewEnabled": True, "agreements": [schedule],
        "pools": [{"tier": t, "reserved": 2, "distributed": 0, "total": 12} for t in ("GTD", "FCFS")],
    }
    root = "/api/collabs"
    base = root + "/campaigns/" + campaign
    path = root + "/workspaces/" + project
    membership = {"role": "FOUNDER", "projectId": project, "workspace": {"project": {"name": "Fixture project"}}}
    data = {
        root+"/my-registrations": {"truncated": False, "registrations": [row]},
        root+"/workspaces": [membership], path: workspace,
        root+"/communities": [{"id": community, "name": "Community A", "officialUrl": "https://example.com"}],
        base+"/collector-evidence": assessment,
    }
    writes, errors = [], []

    def route_request(route):
        req = route.request
        url = urlsplit(req.url)
        if url.netloc != urlsplit(origin).netloc:
            return route.abort()
        key = url.path
        if not key.startswith("/api/"):
            return route.continue_()
        if req.method == "GET" and key in data:
            return route.fulfill(json={"success": True, "data": data[key]})
        if req.method == "POST" and key.startswith(root):
            writes.append((key, req.post_data_json))
            if key in (base+"/collector-evidence/refresh", base+"/collector-appeal"):
                # Persisted assessments are newly observed, unlike the original read.
                instant = datetime.now(timezone.utc)
                times = {"observedAt": instant.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                         "expiresAt": (instant + timedelta(minutes=5)).isoformat(timespec="milliseconds").replace("+00:00", "Z")}
                assessment.update(times)
                for item in assessment["evidence"].values():
                    item.update(times)
            if key == base+"/collector-appeal":
                assessment["appeal"] = {"createdAt": stamp(0), "resolvedAt": None, "reviewReason": None}
            elif key == path+"/proposals/"+agreement+"/decision":
                schedule.update(state="RESERVED", campaign={
                    "id": campaign, "closesAt": stamp(4440), "_count": {"entries": 0},
                    "collectorEligibilityPolicy": {"lockedAt": stamp(0), "policyHash": policy}})
            return route.fulfill(json={"success": True, "data": assessment if key.startswith(base) else {}})
        return route.fulfill(status=404, json={"success": False})

    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.route("**/*", route_request)

    def fits():
        width, viewport = page.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
        if width > viewport + 1:
            overflow = page.evaluate("""Array.from(document.querySelectorAll('body *'))
                .filter(el => el.getBoundingClientRect().right > innerWidth + 1)
                .slice(0, 10).map(el => [el.tagName, el.className, el.getBoundingClientRect().right])""")
            raise AssertionError((page.url, width, viewport, overflow))

    url = origin + "/collabs/eligibility"
    page.goto(url)
    expect(page.get_by_role("heading", name="Pending review")).to_be_visible()
    expect(page.get_by_text("Verified", exact=True)).to_be_visible()
    fits()
    page.get_by_role("button", name="Refresh and save checks").click()
    expect(page.get_by_role("button", name="Check again in", exact=False)).to_be_disabled()
    reason = "Please recheck my evidence."
    page.get_by_role("textbox", name="What should the reviewer check?").fill(reason)
    page.get_by_role("button", name="Submit appeal").click()
    expect(page.get_by_text("Appeal submitted", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="Submit appeal")).to_have_count(0)
    assert writes == [(base+"/collector-evidence/refresh", {}), (base+"/collector-appeal", {"reason": reason})]
    assessment["expiresAt"] = stamp(-1)
    page.reload()
    expect(page.get_by_role("heading", name="Check expired")).to_be_visible()
    expect(page.get_by_text("Verified", exact=True)).to_have_count(0)
    assessment["entryId"] = str(uuid4())
    page.reload()
    expect(page.get_by_text("This response does not match", exact=False)).to_be_visible()
    expect(page.get_by_role("button", name="Submit appeal")).to_have_count(0)
    row["collector"]["canReview"] = False
    page.reload()
    expect(page.get_by_text("Reviews are unavailable", exact=False)).to_be_visible()
    expect(page.get_by_role("button", name="Refresh and save checks")).to_have_count(0)
    print("Passed mobile collector evidence, expiry, appeal and paused preview")

    page.goto(url + "/founder")
    expect(page.get_by_role("heading", name="Plan a preview")).to_be_visible()
    fits()
    page.set_viewport_size({"width": 1320, "height": 900})
    page.get_by_label("Verified community").select_option(community)
    page.get_by_label("GTD spots").fill("2")
    page.get_by_label("FCFS spots").fill("1")
    page.locator('input[type="datetime-local"]').fill("2090-05-20T14:00")
    page.get_by_role("checkbox", name="Request humanity proof", exact=False).check()
    page.get_by_role("button", name="Propose preview").click()
    expect(page.get_by_text("Proposal sent.", exact=False)).to_be_visible()
    key, body = writes[-1]
    assert key == path+"/proposals" and body["communityId"] == community
    assert set(body) == {"collector", "gtd", "fcfs", "communityId", "requestId"}
    assert body["collector"]["config"] == {"enabled": True, "allocationMode": "PROTECTED_COMMUNITY",
        "policyVersion": "collector-eligibility-v1", "policy": {"requireHumanityProof": True}}
    assert body["collector"]["opensAt"].endswith("Z")
    page.get_by_role("button", name="Reserve preview and lock policy").click()
    expect(page.get_by_text("Locked", exact=True)).to_be_visible()
    assert writes[-1] == (path+"/proposals/"+agreement+"/decision", {"decision": "RESERVE"})
    fits()
    workspace["collectorPreviewEnabled"] = False
    page.reload()
    expect(page.get_by_text("Scheduled previews are off", exact=False)).to_be_visible()
    expect(page.get_by_role("button", name="Propose preview")).to_have_count(0)
    membership["role"] = "CM"
    page.reload()
    expect(page.get_by_role("heading", name="No founder projects")).to_be_visible()
    assert len(writes) == 4, writes
    print("Passed founder proposal, reservation, locked policy, off switch and CM access")
    page.close()
    assert not errors, errors
