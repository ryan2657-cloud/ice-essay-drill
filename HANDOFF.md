# HANDOFF — ice-essay-drill

## 1. 목표 및 현재 상태
- 태블릿 반화면 분할(앱 50% + 노트앱 50%)에 최적화한 **보기·채점 전용** 내연기관 기말고사 훈련 웹앱(`C:\dev\ice-essay-drill`) 개편 및 GitHub Pages 배포 완료.
- 타이머·필기·타이핑·좌우분할 기능 제거, 1문항 집중 뷰 + 그래프 상단 고정/접기 + 1탭 채점 전환 + 그래프 18장 여백·로고 크롭 최적화 완료.

## 2. 핵심 결정 사항
- 무의존성 ES Modules 정적 웹앱(포트 `4183`, `앱실행.bat`), `main` 브랜치 푸시 시 `.github/workflows/{ci,pages}.yml` 자동 검증·배포.
- 실전 시험지 탭: 1줄 대문항 드롭다운·세부문항 알약, `📌 고정 ON/OFF` & `▲ 접기` 그래프, `✅ 손풀이 완료 · 채점 시작` 1탭 채점 전환, `◀ 이전 / 다음 ▶` 문항 이동.
- 수식 유도(8) 탭: 상단 `1~8` 점프 바 + 큰 `다음 스텝 보기` 버튼으로 노트앱 손풀이와 병행.
- 이미지 18장: 슬라이드 로고·불필요한 본문/여백을 크롭(`11_p264` 하단 범례 재부착 포함)해 반화면 가독성 극대화.

## 3. 변경된 파일
- `public/index.html`, `public/styles.css`, `public/js/{app,storage}.js`
- `public/js/handwriting.js` (삭제), `public/images/*.png` (18장 크롭)
- `scripts/check.mjs`, `tests/check-legacy.mjs`, `HANDOFF.md`

## 4. 막힌 문제 / 주의사항
- GitHub Pages URL: `https://ryan2657-cloud.github.io/ice-essay-drill/`
- `10_p202_저압EGR_배관구성도.png` 원본 슬라이드 하단 오타 주의 배지 자동 표시됨.

## 5. 다음 할 일
1. 태블릿 반화면에 앱(`https://ryan2657-cloud.github.io/ice-essay-drill/`)과 노트앱을 나란히 띄우고 실전 손풀이·채점 진행.
