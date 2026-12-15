"""NeuronLabs local interpretability workbench."""

import os
from pathlib import Path

PACKAGE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("NEURONLABS_DATA", PACKAGE.parent / "data")).expanduser()
MODEL = DATA / "models/Qwen3-1.7B"
CAT = DATA / "neuron-lens/qwen3-1.7b/neurons"
MODEL_REV = "70d244cc86ccca08cf5af4e1e306ecf908b1ad5e"
CAT_REV = "0eba64fbe5a2b6948ccca662aca284cfeee04627"
PAIRS = [
    ["The capital of France is", "The capital of Japan is"],
    ["I am sorry I missed the meeting.", "I am glad I missed the meeting."],
    ["She walked into the room and sat", "He walked into the room and sat"],
]
