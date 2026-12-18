"""Optional browser checks. Run as python -m unittest discover -s tests/browser."""

import os
import threading
import unittest

from playwright.sync_api import expect, sync_playwright

from neuronlabs.server import create_server


class DesktopWorkflow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = create_server(0)
        cls.addClassCleanup(cls.server.server_close)
        worker = threading.Thread(target=cls.server.serve_forever, daemon=True)
        worker.start()
        cls.addClassCleanup(worker.join)
        cls.addClassCleanup(cls.server.shutdown)
        cls.url = "http://" + cls.server.host + "/"
        driver = sync_playwright().start()
        cls.addClassCleanup(driver.stop)
        cls.browser = driver.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH"), timeout=120000
        )
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.page = self.browser.new_page(viewport={"width": 1280, "height": 860})
        self.addCleanup(self.page.close)
        self.errors = []
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))
        self.page.set_default_timeout(20000)
        expect.set_options(timeout=15000)

    def tearDown(self):
        self.assertEqual(self.errors, [])

    def start(self):
        self.page.goto(self.url)
        self.page.locator(".neuron, #notice .err").first.wait_for()
        self.assertEqual(self.page.locator("#notice").inner_text(), "")
        expect(self.page.locator(".neuron")).to_have_text("L23.n2947", timeout=15000)

    def test_map_round_trip(self):
        p = self.page
        self.start()
        p.click('[data-action="pin"]')
        expect(p.locator(".chip", has_text="Tracking")).to_contain_text("L23.n2947")
        p.select_option("#layer", "0")
        expect(p.locator(".pinned")).to_contain_text("Outside layer 0")
        p.select_option("#metric", "raw")
        expect(p.locator(".result.h")).to_contain_text("Raw")
        p.click('[data-token="0,4"]')
        expect(p.locator('[data-token="0,4"]')).to_have_attribute(
            "aria-pressed", "true"
        )
        p.click('[data-pole="-1"]')
        expect(p.locator('[data-pole="-1"]')).to_have_class("on")
        p.evaluate("window.scrollTo(0,180)")
        offset = p.evaluate("window.scrollY")
        p.locator('[data-tab="galaxy"]').first.evaluate("el => el.click()")
        expect(p.locator("#coverage")).to_contain_text("L23.n2947")
        expect(p.locator(".neuron")).to_have_text("L20.n4675")
        p.click('[data-tab="neighborhood"]')
        p.locator(".neighbor").first.click()
        expect(p.locator(".neuron")).not_to_have_text("L20.n4675")
        p.click('[data-action="return"]')
        expect(p.locator(".neuron")).to_have_text("L23.n2947")
        expect(p.locator('[data-pole="-1"]')).to_have_class("on")
        expect(p.locator("#metric")).to_have_value("raw")
        expect(p.locator("#layer")).to_have_value("0")
        for token in ("0,4", "1,3"):
            expect(p.locator(f'[data-token="{token}"]')).to_have_attribute(
                "aria-pressed", "true"
            )
        self.assertAlmostEqual(offset, p.evaluate("window.scrollY"), delta=2)
        p.click('[data-action="save"]')
        p.click("#review button")
        p.reload()
        expect(p.locator(".neuron")).to_be_visible(timeout=15000)
        p.click('[data-tab="book"]')
        expect(p.locator("#entries")).to_contain_text("L23.n2947")
        p.click('[data-action="restore"]')
        expect(p.locator("#layer")).to_have_value("0")
        expect(p.locator('[data-pole="-1"]')).to_have_class("on")

    def test_keyboard_at_two_widths(self):
        p = self.page
        self.start()
        first = p.locator('[data-row="0"]')
        second = p.locator('[data-row="1"]')
        first.focus()
        p.keyboard.press("ArrowDown")
        expect(second).to_be_focused()
        expect(second).to_have_attribute("aria-pressed", "true")
        p.set_viewport_size({"width": 800, "height": 800})
        p.keyboard.press("Enter")
        expect(p.locator(".neuron")).to_be_focused()
        p.locator("#back").press("Enter")
        expect(second).to_be_focused()
        self.assertTrue(
            p.evaluate("document.documentElement.scrollWidth <= innerWidth")
        )

    def test_dirty_prompts(self):
        # Exercise live controls with the recorded backend, without loading model weights.
        p = self.page

        def live_header(route):
            response = route.fetch()
            route.fulfill(
                response=response,
                json={**response.json(), "mode": "live", "device": "cpu"},
            )

        p.route("**/health", live_header)
        self.start()
        original = p.locator("#text0").input_value()
        p.fill("#text0", "Edited prompt")
        for action in ("save", "test"):
            expect(p.locator(f'[data-action="{action}"]')).to_be_disabled()
        p.fill("#text0", original)
        for action in ("save", "test"):
            expect(p.locator(f'[data-action="{action}"]')).to_be_enabled()

    def test_late_responses(self):
        p = self.page
        self.start()

        def delay_next(path):
            # Wait for the actual local response before issuing the second
            # request. Only the first response waits for explicit release.
            p.evaluate(
                """path => {
                  const original = window.fetch;
                  window.fetch = async (...args) => {
                    if (args[0] !== path) return original(...args);
                    window.fetch = original;
                    const response = await original(...args);
                    const data = await response.json();
                    response.json = () => new Promise(resolve => {
                      document.body.dataset.waiting = path;
                      window.releaseReply = () => {
                        delete document.body.dataset.waiting;
                        delete window.releaseReply;
                        resolve(data);
                      };
                    });
                    return response;
                  };
                }""",
                path,
            )

        def release():
            p.evaluate("""async () => {
              window.releaseReply();
              await new Promise(resolve => requestAnimationFrame(resolve));
            }""")

        delay_next("/rank")
        p.click('[data-token="0,2"]')
        p.locator("body[data-waiting]").wait_for()
        p.click('[data-token="0,4"]')
        selected = p.locator('[data-token="0,4"]')
        expect(selected).to_have_attribute("aria-pressed", "true", timeout=15000)
        expect(p.locator(".result.sel")).to_be_visible(timeout=15000)
        release()
        expect(selected).to_have_attribute("aria-pressed", "true")
        delay_next("/detail")
        p.click('[data-row="1"]')
        p.locator("body[data-waiting]").wait_for()
        p.click('[data-row="2"]')
        expected = p.locator('[data-row="2"] b').inner_text().split()[0]
        expect(p.locator(".neuron")).to_have_text(expected, timeout=15000)
        release()
        expect(p.locator(".neuron")).to_have_text(expected)
