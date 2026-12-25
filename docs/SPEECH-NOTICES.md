# Speech recognition: licenses and credits

Dictation runs entirely on your computer with these open-source parts:

- **sherpa-onnx**, the speech engine, by the Next-gen Kaldi team. Apache License 2.0. https://github.com/k2-fsa/sherpa-onnx
- **ONNX Runtime**, used by sherpa-onnx, by Microsoft. MIT License. https://github.com/microsoft/onnxruntime
- **Silero VAD**, which finds where speech starts and stops. MIT License. https://github.com/snakers4/silero-vad
- **Parakeet TDT-CTC 110M** (built in) and **Parakeet TDT 0.6B v3** (optional download), by NVIDIA. Creative Commons Attribution 4.0. Converted to ONNX and quantized by the sherpa-onnx project. https://huggingface.co/nvidia
- **Korean Zipformer** (optional download), trained on KsponSpeech by johnBamma and converted by the sherpa-onnx project. Apache License 2.0. https://huggingface.co/k2-fsa/sherpa-onnx-zipformer-korean-2024-06-24
- **SenseVoiceSmall** (optional download), by FunAudioLLM. FunASR Model License. https://github.com/FunAudioLLM/SenseVoice

License texts: https://www.apache.org/licenses/LICENSE-2.0, https://creativecommons.org/licenses/by/4.0/legalcode, https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE
