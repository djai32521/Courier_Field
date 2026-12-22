# 📦 쿠리어 필드 (Courier Field)

> **Google AI Studio · Gemini API + Three.js**로 만든 무료 3D 아이소메트릭 택배 배달 게임
> 파스텔 장난감 도시 '마시멜로 타운'을 미니 택배차로 누비며 2분 30초 동안 소포를 배달하세요. 주문·손님 메모·근무 평가는 Gemini가 만들어 줍니다.

**🔗 바로 플레이:** https://djai32521.github.io/Courier_Field/
**🧪 데모 모드(API 키 없이 모든 기능):** https://djai32521.github.io/Courier_Field/?demo

![쿠리어 필드 게임 화면](docs/game_ko.png)

## 주요 기능

| 기능 | 설명 |
|---|---|
| 🚚 3D 아이소메트릭 운전 | Three.js 직교 카메라, 파스텔 집·공원·나무가 있는 13×13 격자 장난감 도시, 그림자 |
| 📦 배달 루프 | 창고에서 최대 3개 적재 → 같은 색 표시가 뜬 집 앞에 서면 배달 완료 |
| ⚡ 점수 시스템 | 빠른 배달 보너스(40초 제한), 12초 안에 연속 배달하면 콤보, 🥚 취급주의 소포는 충돌 시 보너스 소멸 |
| 🧭 길 안내 | 화면 상단 방향 화살표 + 거리, 아이소메트릭 미니맵 |
| ✨ AI 주문 생성 | 배송 테마를 적으면 Gemini가 손님·내용물·메모·취급주의 여부를 **구조화 출력(JSON)**으로 생성 |
| 📝 AI 근무 평가 | 근무 종료 후 배달 수·평균 시간·콤보·충돌 기록을 Gemini가 분석해 등급과 팁 제시 |
| 🔊 효과음 | 음원 파일 없이 WebAudio로 직접 합성 |
| 📱 모바일 | 터치 방향 패드, 반응형 HUD |
| 🌐 한국어 / English | 기본 한국어, 상단 버튼으로 전환 (`?lang=en`) |
| 🔒 개인정보 | 서버 없음. API 키는 브라우저 localStorage에만 저장 |

## 사용 방법

1. 키 없이도 바로 **🚚 배달 시작**을 눌러 기본 주문으로 플레이할 수 있습니다.
2. AI 기능을 쓰려면 [Google AI Studio](https://aistudio.google.com/apikey)에서 **Get API key**로 무료 키를 발급합니다.
3. 오른쪽 위 **API 키** 버튼에 붙여넣고 저장합니다. (기본 모델: `gemini-2.5-flash`)
4. 시작 화면에 배송 테마(예: "크리스마스 이브")를 적고 **✨ AI로 주문 생성** → 배달 시작.
5. 방향키/WASD(모바일은 화면 패드)로 운전 → 근무가 끝나면 **평가 받기**.

## 핵심 코드 — Gemini 구조화 출력으로 게임 데이터 만들기

```js
const ORDER_SCHEMA = {
  type: "OBJECT",
  properties: {
    briefing: { type: "STRING" },
    orders: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          recipient: { type: "STRING" },  // 손님(동물 캐릭터/가게)
          item:      { type: "STRING" },  // 내용물
          note:      { type: "STRING" },  // 배송 메모
          fragile:   { type: "BOOLEAN" }  // 취급주의 → 게임 규칙에 반영
        },
        required: ["recipient", "item", "note", "fragile"]
      }
    }
  },
  required: ["briefing", "orders"]
};
const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-goog-api-key": API_KEY },
  body: JSON.stringify({
    contents: [{ role: "user", parts: [{ text: "테마: 크리스마스 이브. 택배 주문 10개와 브리핑을 만드세요." }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: ORDER_SCHEMA }
  })
});
```

## 로컬 실행

빌드 과정이 없는 순수 HTML/CSS/JS 앱입니다. ES 모듈을 쓰므로 `file://`로 열지 말고 로컬 서버로 실행하세요.

```bash
git clone https://github.com/djai32521/Courier_Field.git
cd Courier_Field
npx serve .        # 또는 python -m http.server 8080
```

## 파일 구조

```
index.html   화면 구조 + SEO 메타태그 + JSON-LD + three.js importmap
app.js       Three.js 도시·택배차·게임 루프, Gemini 호출(주문 생성·근무 평가), HUD·미니맵, 효과음
i18n.js      한국어/영어 문구 + 데모 주문
styles.css   스타일 (반응형, 모바일 터치 패드)
```

## 시리즈: Google AI Studio 앱 17선

14번째 앱입니다. 전체 목록과 다른 앱은 블로그와 [GitHub 프로필](https://github.com/djai32521)에서 확인하세요.

## 라이선스

MIT

---

### English

**Courier Field** — a free 3D isometric delivery game built with Google AI Studio (Gemini API) and Three.js. Drive a tiny van around the pastel toy city of Marshmallow Town and deliver as many parcels as you can in 2:30. Enter a delivery theme and Gemini generates the orders (recipient, item, note, fragile flag) as structured JSON; after the shift, Gemini reviews your stats. Playable without an API key (`?demo` shows every feature). Korean by default, English via the top-right toggle.
