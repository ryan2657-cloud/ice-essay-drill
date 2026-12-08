# HANDOFF — ice-essay-drill

## 1. 목표 및 현재 상태
- 내연기관 기말고사(상단 그래프·선도 제시 + 손풀기 유도 + 10분+ 장문 서술) 대비 웹앱(`C:\dev\ice-essay-drill`) 구축 및 GitHub Pages 배포 완료.
- 태블릿 3단계 학습(감 잡기 → 빈칸 인출 → 실전 쓰기), 좌우 분할 + 그래프 직접 주석 필기, 나란히 비교 + 에빙하우스 약점 추천 및 필기 버그 6종 수정 완료.

## 2. 핵심 결정 사항
- 무의존성 ES Modules 정적 웹앱(포트 `4183`, `앱실행.bat`), `main` 브랜치 푸시 시 `.github/workflows/{ci,pages}.yml` 자동 검증·배포.
- 필기 엔진(`handwriting.js`): `baseCanvas` $O(1)$ 캐시, `➖ 칸 줄이기`/`➕ 칸 늘리기`, iPad `touchType === 'stylus'` 가드, 그래프 정규화 좌표(`0~1`) 오버레이, 수식 유도(`deriv-*`) 백지 필기 지원.
- 저장(`storage.js`): `studyStep`, `splitView`, `reviewMeta` 및 `saveState` 용량 초과 경고 반환 추가(`schemaVersion: 1` 호환 유지).

## 3. 변경된 파일
- `public/js/{app,handwriting,storage}.js`, `public/styles.css`
- `tests/check-legacy.mjs`, `HANDOFF.md`

## 4. 막힌 문제 / 주의사항
- GitHub Pages URL: `https://ryan2657-cloud.github.io/ice-essay-drill/`
- `10_p202_저압EGR_배관구성도.png` 원본 슬라이드 하단 오타 주의 배지 자동 표시됨.

## 5. 다음 할 일
1. 태블릿 브라우저에서 `https://ryan2657-cloud.github.io/ice-essay-drill/` 접속 후 3단계 학습·그래프 주석·나란히 비교 실전 훈련 진행.
