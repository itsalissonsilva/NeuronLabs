"""Launch NeuronLabs from the repository root."""

import argparse
import webbrowser

from .server import create_server


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument(
        "--no-browser",
        action="store_true",
        help="print the address without opening a tab",
    )
    cli.add_argument(
        "--live",
        action="store_true",
        help="use local Qwen weights and the full catalog",
    )
    cli.add_argument("--port", default=8787, type=int)
    args = cli.parse_args()
    try:
        server = create_server(args.port, args.live)
    except ModuleNotFoundError as exc:
        cli.error(
            f"{exc}. Install live dependencies with python -m pip install -r requirements.txt"
        )
    except OSError as exc:
        cli.error(f"{exc}. Try another --port.")
    with server:
        url = "http://" + server.host + "/"
        print(f"NeuronLabs ({server.mode}) {url}", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
