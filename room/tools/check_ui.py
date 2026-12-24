"""Browser smoke test against a loopback demo only. Requires Playwright."""
import argparse
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


def check(base, channel=None, screenshot=None):
    assert urlparse(base).hostname in ("localhost","127.0.0.1","::1"), "Use a local demo"
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel=channel,headless=True)
        for width,height in ((1440,900),(390,844),(320,700)):
            page=browser.new_page(viewport={"width":width,"height":height},reduced_motion="reduce")
            errors=[];bad=[]
            page.on("pageerror",lambda err:errors.append(str(err)))
            page.on("response",lambda r:bad.append(r.status) if r.status>=400 else None)
            assert page.request.get(base+"/api/health").json()["mode"]=="demo"
            page.goto(base,wait_until="networkidle",timeout=25000)
            page.locator("#screen-chat-content article").first.wait_for(state="attached")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            if width<800:
                expect(page.locator("#mobile-chat-console")).to_be_visible()
                expect(page.locator("#mobile-console-subtitle")).to_contain_text("synthetic")
                expect(page.locator("#mobile-chat-messages article")).to_have_count(3)
                page.locator("#mobile-room-open").click()
            else:
                expect(page.locator("#service-state")).to_have_text("Demo")
                page.locator("#mode-readable").click()
                expect(page.locator("#readable-messages")).to_be_visible()
                page.locator("#mode-immersive").click()
            page.locator("#screen-chat").focus()
            page.keyboard.press("Enter")
            expect(page.locator('[role=dialog]')).to_be_visible()
            expect(page.locator("#zoom-meta")).to_contain_text("synthetic")
            expect(page.locator("#zoom-content article")).to_have_count(3)
            page.keyboard.press("Escape")
            expect(page.locator("#zoom-layer")).to_have_attribute("aria-hidden","true")
            if width==1440 and screenshot:
                page.locator("#screen-chat").blur()
                page.screenshot(path=str(screenshot))
            art=page.evaluate("""() => {const bg=getComputedStyle(document.querySelector('.room-shell')).backgroundImage;
                return Boolean(bg.includes('backgrounds/krabs-lagoon-room-')) && [...document.images].every(i=>i.complete && i.naturalWidth>0)}""")
            assert art and not errors and not bad,(art,errors,bad)
            print(f"{width}px: fixture chat, original artwork, controls and zoom OK")
            page.close()
        browser.close()


if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--url",default="http://127.0.0.1:8000")
    p.add_argument("--channel",default=None)
    p.add_argument("--screenshot",type=Path)
    args=p.parse_args()
    check(args.url.rstrip("/"),args.channel,args.screenshot)
