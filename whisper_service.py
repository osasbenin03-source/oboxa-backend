"""
Lightweight Whisper transcription microservice.
Runs as a separate process alongside Node.js.
Accepts audio via stdin, returns JSON to stdout.
"""
import sys
import json
import tempfile
import os

def transcribe(audio_path):
    try:
        import whisper
        model = whisper.load_model("tiny")  # tiny = smallest model, ~40MB RAM
        result = model.transcribe(audio_path, language=None, fp16=False)
        segments = []
        for s in result.get("segments", []):
            text = s.get("text", "").strip()
            seg_type = "instrumental" if not text or len(text) < 3 else "vocal"
            segments.append({
                "start": s.get("start", 0),
                "end":   s.get("end", 0),
                "text":  text,
                "type":  seg_type
            })
        overall = "vocal" if any(s["type"] == "vocal" for s in segments) else "instrumental"
        return {"text": result.get("text", "").strip(), "segments": segments, "type": overall}
    except Exception as e:
        return {"text": "", "segments": [], "type": "instrumental", "error": str(e)}

if __name__ == "__main__":
    # Read audio file path from argv
    if len(sys.argv) < 2:
        print(json.dumps({"error": "no file path provided"}))
        sys.exit(1)
    audio_path = sys.argv[1]
    result = transcribe(audio_path)
    print(json.dumps(result))
