import os
import tempfile
import unittest
from unittest import mock

from ankidoctor import __main__ as cli
from ankidoctor import web


class DistDirTest(unittest.TestCase):
    def test_points_at_web_dist(self):
        path = web.dist_dir()
        self.assertEqual(os.path.basename(path), "dist")
        self.assertEqual(os.path.basename(os.path.dirname(path)), "web")


class ServeTest(unittest.TestCase):
    def test_missing_build_exits_with_instructions(self):
        with tempfile.TemporaryDirectory() as tmp:
            with mock.patch.object(web, "dist_dir", return_value=tmp):
                with self.assertRaises(SystemExit) as ctx:
                    web.serve(open_browser=False)
        self.assertIn("npm run build", str(ctx.exception))


class TatoebaProxyTest(unittest.TestCase):
    def test_search_url_encodes_query(self):
        url = web.tatoeba_search_url("勉強 する")
        self.assertIn("tatoeba.org/en/api_v0/search?", url)
        self.assertIn("from=jpn", url)
        self.assertNotIn("to=eng", url)
        self.assertIn("query=%E5%8B%89%E5%BC%B7+%E3%81%99%E3%82%8B", url)
        self.assertNotIn("has_audio", url)

    def test_search_url_can_require_audio(self):
        self.assertIn("has_audio=yes", web.tatoeba_search_url("勉強", has_audio=True))

    def test_audio_id_from_path(self):
        self.assertEqual(web.audio_id_from_path("/api/tatoeba/audio/1048069"), "1048069")
        self.assertIsNone(web.audio_id_from_path("/api/tatoeba/audio/../etc"))
        self.assertIsNone(web.audio_id_from_path("/api/tatoeba/search"))


class DeepLTest(unittest.TestCase):
    def test_free_and_pro_endpoints(self):
        self.assertEqual(web.deepl_endpoint("abc:fx"), web.DEEPL_FREE_URL)
        self.assertEqual(web.deepl_endpoint("abc"), web.DEEPL_PRO_URL)

    def test_translate_parses_response(self):
        class FakeResponse:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self):
                return b'{"translations":[{"text":"Hello"}]}'

        with mock.patch("urllib.request.urlopen", return_value=FakeResponse()) as urlopen:
            self.assertEqual(web.deepl_translate("こんにちは", "key:fx"), "Hello")

        request = urlopen.call_args[0][0]
        self.assertEqual(request.full_url, web.DEEPL_FREE_URL)
        self.assertEqual(request.headers.get("Authorization"), "DeepL-Auth-Key key:fx")


class ParserTest(unittest.TestCase):
    def test_web_subcommand(self):
        args = cli._build_parser().parse_args(["web", "--no-browser"])
        self.assertIs(args.func, cli.cmd_web)
        self.assertTrue(args.no_browser)
        self.assertEqual(args.port, web.DEFAULT_PORT)


if __name__ == "__main__":
    unittest.main()
