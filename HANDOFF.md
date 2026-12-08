# HANDOFF — ice-essay-drill

## 1. 목표 및 현재 상태
- 태블릿 반화면 보기·채점 전용 내연기관 기말고사 훈련 웹앱(`C:\dev\ice-essay-drill`) 구축 및 GitHub Pages 배포 완료.
- 출제확률 순(`🔥 최상 S+` → `🔴 매우 높음 S` → `🟠 높음 A`) 17세부문항·6유도·16그래프 선별 및 17문항 전체 **개조식 명사형 실전 최소 답안(`shortAnswer`, 2~4줄·핵심 3키워드 강조)** 적용 완료.

## 2. 핵심 결정 사항
- 채점 화면 ③번에 **시험지 최소 답안(개조식 · 핵심 3키워드)**을 기본 노출하고, 기존 장문 모범답안(`modelAnswer`)은 접이식(`<details>`)으로 보존.
- 감점 방지 필수 수식·기호·영문 전공 용어 및 인과 화살표(`→`)는 최소 답안에도 빠짐없이 유지.

## 3. 변경된 파일
- `public/data/ice-final-exam.json`, `public/js/app.js`, `public/styles.css`
- `scripts/check.mjs`, `HANDOFF.md`

## 4. 막힌 문제 / 주의사항
- GitHub Pages URL: `https://ryan2657-cloud.github.io/ice-essay-drill/`
- `10_p202_저압EGR_배관구성도.png` 원본 슬라이드 하단 오타 주의 배지 자동 표시됨.

## 5. 다음 할 일
1. 태블릿 반화면에 앱(`https://ryan2657-cloud.github.io/ice-essay-drill/`)을 띄우고 `🔥 최상 S+` 문항부터 개조식 최소 답안 기준으로 손풀이·채점 진행.
