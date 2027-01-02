# Records the Japanese track's letters and words with ElevenLabs. A second model writes down what it hears, and a take is kept
# only when that is the right word. Each is said twice, because this voice garbles very short text (2027-01-01: a third of the
# single words came out as something else). Words are sent in kanji: kana text gave 正解 the wrong melody (a fluent speaker
# heard it). The machine check hears a wrong word, never a wrong melody, so a fluent person still listens.
# Usage: python3 scripts/record-japanese-voice.py OUT [text,text]   Needs ELEVENLABS_API_KEY; VOICE picks another voice.
# A file that is already there is left alone. What never passed is not saved; it is listed, and the exit code is 1.
import json, os, pathlib, re, sys, urllib.request, uuid
from concurrent.futures import ThreadPoolExecutor
KEY = os.environ["ELEVENLABS_API_KEY"]; VOICE = os.environ.get("VOICE", "MXKtCrra8fvlDUbfKUT1")
OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True); ONLY = sys.argv[2].split(",") if len(sys.argv) > 2 else None
LETTERS = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわんがぎぐげござじずぜぞだでどばびぶべぼぱぴぷぺぽ"
WORDS = {"いぬ": "犬", "ねこ": "猫", "うさぎ": "うさぎ", "おふろ": "お風呂", "だんご": "団子", "あしあと": "足跡", "とり": "鳥", "さる": "猿", "きつね": "きつね", "おかし": "お菓子", "りんご": "りんご", "くつした": "靴下",
         "はな": "花", "みず": "水", "やま": "山", "そら": "空", "ゆき": "雪", "さかな": "魚", "くるま": "車", "たまご": "卵", "てがみ": "手紙", "ともだち": "友達"}
ALSO = {"き": "木気黄", "に": "二2", "ひ": "火日", "て": "手", "め": "目", "え": "絵", "と": "戸", "は": "歯葉", "ほ": "帆", "み": "実", "か": "蚊", "す": "酢", "い": "胃", "う": "鵜", "お": "尾", "せ": "背", "ち": "血", "つ": "津", "な": "名", "ね": "根", "の": "野", "ま": "間", "や": "矢", "ゆ": "湯", "わ": "輪", "じ": "字", "ご": "五5", "く": "九9", "し": "四詩死", "はな": "鼻", "とり": ["取り"], "さ": "差", "ば": "場", "ど": ["度", "どう"], "ん": ["うん"], "ぴ": "P", "び": "B", "じ ": "G"}
WAYS = [("eleven_v3", "{0}。　{0}。", {}), ("eleven_flash_v2_5", "{0}。　{0}。", {"previous_text": "次の言葉をよく聞いてください。"}), ("eleven_v3", "{0}、{0}。", {}), ("eleven_multilingual_v2", "{0}。　{0}。", {}), ("eleven_v3", "「{0}」。「{0}」。", {}), ("eleven_flash_v2_5", "{0}。　{0}。", {}),
        ("eleven_v3", "{0}！　{0}！", {}), ("eleven_v3", "{0}…　{0}…", {}), ("eleven_multilingual_v2", "{0}！　{0}！", {}), ("eleven_v3", "{0}。　{0}。", {}), ("eleven_v3", "{0}。　{0}。", {"seed": 7}), ("eleven_v3", "{0}。　{0}。", {"seed": 21})]
def post(url, data, ctype):
    return urllib.request.urlopen(urllib.request.Request(url, data=data, headers={"xi-api-key": KEY, "Content-Type": ctype}), timeout=45).read()
def say(written, way):
    model, shape, more = WAYS[way]
    body = {"text": shape.format(written), "model_id": model, **more, **({} if "multilingual" in model else {"language_code": "ja"})}
    return post(f"https://api.elevenlabs.io/v1/text-to-speech/{VOICE}?output_format=mp3_44100_64", json.dumps(body).encode(), "application/json")
def hear(audio):
    b = uuid.uuid4().hex
    form = b"".join(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in (("model_id", "scribe_v1"), ("language_code", "ja")))
    form += f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="a.mp3"\r\nContent-Type: audio/mpeg\r\n\r\n'.encode() + audio + f"\r\n--{b}--\r\n".encode()
    return json.loads(post("https://api.elevenlabs.io/v1/speech-to-text", form, f"multipart/form-data; boundary={b}"))["text"]
kana = lambda t: "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c for c in re.sub(r"[\s。、！？!?「」,.・ーっッ]", "", t))
def right(text, heard):
    got = kana(heard); return any(got == kana(a) + kana(b) for w in [[text, WORDS.get(text, text), *ALSO.get(text, "")]] for a in w for b in w)
def take(text):
    f = OUT / ("-".join(f"{ord(c):x}" for c in text) + ".mp3")
    if f.exists(): return text, "kept", ""
    tried = []
    for way in range(len(WAYS)):
        try: audio = say(WORDS.get(text, text), way); heard = hear(audio)
        except Exception as e: tried.append(f"FAILED {e}"); continue
        if right(text, heard): f.write_bytes(audio); return text, f"ok way={way}", heard
        tried.append(heard)
    return text, "NOT SAVED", " | ".join(tried)
with ThreadPoolExecutor(8) as pool: rows = list(pool.map(take, [t for t in [*LETTERS, *WORDS] if not ONLY or t in ONLY]))
bad = [row for row in rows if row[1] == "NOT SAVED"]
for row in bad: print(*row, sep="\t")
print(f"{len(rows) - len(bad)} of {len(rows)} recorded and heard right"); sys.exit(1 if bad else 0)
