import re


def coordinate(code):
    m = re.fullmatch(r"[lL]?(\d+)[. :/]+[nN]?(\d+)", code.strip())
    if m and int(m[1]) < 28 and int(m[2]) < 6144:
        return int(m[1]), int(m[2])
    raise ValueError("Use a valid neuron ID such as L20.n4675.")


def validate(path, data):
    if not isinstance(data, dict):
        raise ValueError("Expected a JSON object")
    if path not in ("/rank", "/compare", "/ablate", "/catalog", "/detail"):
        raise ValueError("Unknown action")
    if path in ("/rank", "/catalog"):
        if type(data["layer"]) is not int or data["layer"] not in range(-1, 28):
            raise ValueError("Invalid layer")
    if path == "/rank" and data["metric"] not in ("relative", "raw"):
        raise ValueError("Unknown ranking method")
    if path == "/catalog" and (
        data["field"] not in ("both", "fires", "writes")
        or type(data["skip"]) is not int
        or not 0 <= data["skip"] <= 344064
    ):
        raise ValueError("Invalid catalog filter")
    if path == "/detail" and data["pole"] not in (1, -1):
        raise ValueError("Choose a positive or negative pole")
    if path in ("/ablate", "/detail"):
        coordinate(data["id"])
    if path in ("/compare", "/rank") and data.get("target"):
        coordinate(data["target"])
