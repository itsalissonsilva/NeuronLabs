"""Exercise the app over HTTP with no model, network downloads or pip packages."""

import json
import math
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from neuronlabs import PAIRS
from neuronlabs.server import create_server


class Workbench(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = create_server(0)
        cls.origin = "http://" + cls.server.host
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.thread.join()
        cls.server.server_close()

    def call(self, path, data=None, origin=None):
        headers = {"Content-Type": "application/json", "Origin": origin or self.origin}
        req = Request(
            self.origin + path,
            data=json.dumps(data).encode() if data is not None else None,
            headers=headers,
        )
        with urlopen(req, timeout=10) as response:
            if response.headers.get_content_type() == "application/json":
                return json.load(response)
            return response.read().decode()

    def test_app(self):
        self.assertIn("app.js", self.call("/"))
        self.assertIn("createMaps", self.call("/app.js"))
        self.assertIn("type=\"module\"", self.call("/"))
        self.assertIn("export async function api", self.call("/api.js"))
        self.assertIn("export class Comparison", self.call("/session.js"))
        self.assertIn(".nav", self.call("/styles.css"))
        info = self.call("/health")
        self.assertEqual(info["mode"], "demo")
        self.assertEqual(info["pairs"], PAIRS)
        self.assertGreater(info["neurons"], 290)

    def test_recorded_comparisons(self):
        for texts in PAIRS:
            result = self.call("/compare", dict(texts=texts))
            run = result["run"]
            self.assertEqual(run["texts"], texts)
            self.assertEqual(len(result["rows"]), 24)
            self.assertTrue(all(math.isfinite(row["score"]) for row in result["rows"]))
            self.assertGreater(abs(result["rows"][0]["score"]), 0)
            if texts == PAIRS[0]:
                self.assertEqual(run["positions"], [3, 3])
                self.assertEqual(
                    [p["token"].strip() for p in run["pred"]], ["Paris", "Tokyo"]
                )
            rows = self.call(
                "/rank",
                dict(
                    uid=run["uid"],
                    pos=[0, 1],
                    layer=0,
                    metric="raw",
                    target="L20.n4675",
                ),
            )
            self.assertEqual(rows[0]["id"], "L20.n4675")
            self.assertTrue(all(r["id"].startswith("L0.") for r in rows[1:]))
            row = rows[0]
            record = self.call(
                "/detail", dict(id=row["id"], pole=row["pole"], uid=run["uid"])
            )
            a, b = record["trace"]
            self.assertAlmostEqual(row["score"], a[0] - b[1])
            self.assertEqual([len(a), len(b)], list(map(len, run["tokens"])))

    def test_catalog_and_maps(self):
        layout = self.call("/map.json")
        ids = layout["ids"]
        self.assertEqual(len(layout["pos"]), len(ids) * 2)
        self.assertEqual(len(layout["near"]), len(ids) * 2)
        for i, j, *_ in layout["links"]:
            self.assertIn(i, range(len(ids)))
            self.assertIn(j, range(len(ids)))
        catalog = dict(q="", field="both", skip=0, layer=-1)
        rows = []
        while True:
            page = self.call("/catalog", catalog)
            self.assertTrue(page["rows"])
            rows.extend(page["rows"])
            if len(rows) >= page["total"]:
                break
            catalog["skip"] = len(rows)
        lookup = {(r["id"], r["pole"]): r for r in rows}
        self.assertEqual(len(lookup), self.call("/health")["neurons"] * 2)
        for i, code in enumerate(ids):
            for k, pole in enumerate((1, -1)):
                r = lookup[code, pole]
                self.assertEqual([r["fires"], r["writes"]], layout["labels"][i * 2 + k])
        exact = self.call("/catalog", dict(catalog, q="20:4675", skip=0))
        self.assertEqual(exact["total"], 2)

    def test_errors(self):
        payload = dict(uid="sample-0", pos=[0, 999], layer=-1, metric="raw")
        for endpoint, data in [
            ("/compare", dict(texts=["custom", "prompts"])),
            ("/ablate", dict(id="L20.n4675")),
            ("/rank", payload),
            ("/rank", dict(payload, pos=[0, 0], metric="invalid")),
            ("/detail", dict(id="L20.n4675", pole=0)),
        ]:
            with self.assertRaises(HTTPError) as exc:
                self.call(endpoint, data)
            exc.exception.close()
            self.assertEqual(exc.exception.code, 400)
        with self.assertRaises(HTTPError) as exc:
            self.call("/compare", dict(texts=PAIRS[0]), origin="https://example.org")
        exc.exception.close()
        self.assertEqual(exc.exception.code, 403)
