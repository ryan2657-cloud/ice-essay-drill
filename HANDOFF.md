# HANDOFF — ice-essay-drill

## 1. 목표 및 현재 상태
- 태블릿 반화면 보기·채점 전용 내연기관 기말고사 훈련 웹앱(`C:\dev\ice-essay-drill`) 고확률 핵심 선별 및 GitHub Pages 배포 완료.
- 미수업/저확률 5개 항목 제외 후 **6대문항 17세부문항 · 6유도 · 16그래프**를 출제 확률 순(`🔥 최상 S+` → `🔴 매우 높음 S` → `🟠 높음 A`)으로 상단 정렬.

## 2. 핵심 결정 사항
- 제외 항목: Zeldovich `NOx` 유도(`d8`), `e-fuel/SAF`(`m6-3`), `HRR` 유도(`d1`/`m1-1`), 아레니우스·생성엔탈피 식, `p.194`/`p.289` 저확률 그래프(`g04`/`g03`).
- 판서 2(`P_inj > 500~3000 bar`, `Atomization→Area→Q̇→Evap↑`)·판서 4(`SI m_f~m_a·MBT`, `PFI+점화원`)·본딩에너지(`240÷2 = 120 MJ/kg`) 보완.
- 모든 탭(시험지·유도·그래프·복습) 상단에 확률 배지(`S+`/`S`/`A`) 표시.

## 3. 변경된 파일
- `public/data/ice-final-exam.json`, `public/index.html`, `public/styles.css`, `public/js/app.js`
- `scripts/check.mjs`, `HANDOFF.md`

## 4. 막힌 문제 / 주의사항
- GitHub Pages URL: `https://ryan2657-cloud.github.io/ice-essay-drill/`
- `10_p202_저압EGR_배관구성도.png` 원본 슬라이드 하단 오타 주의 배지 자동 표시됨.

## 5. 다음 할 일
1. 태블릿 반화면에 앱(`https://ryan2657-cloud.github.io/ice-essay-drill/`)을 띄워 최상단 `🔥 최상 S+` 문항부터 순서대로 손풀이·채점 진행.
