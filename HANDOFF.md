# HANDOFF — ice-essay-drill

## 1. 목표 및 현재 상태
- 내연기관 기말고사(상단 그래프·선도 제시 + 손풀기 유도 + 10분+ 장문 서술) 대비 웹앱(`C:\dev\ice-essay-drill`) 구축, 태블릿 펜 필기 지원 및 GitHub Pages 배포 설정 완료.
- `c:\대학시험\NotebookLM_소스\06_실전_모의시험지_6대문항_장문서술_모범답안.md`와 앱 데이터(`ice-final-exam.json`) 100% 동기화 유지.

## 2. 핵심 결정 사항
- 무의존성 ES Modules 정적 웹앱(포트 `4183`, SSE 핫리로드, `앱실행.bat` 원클릭 실행).
- 기본 답안 입력을 `✏️ 펜 필기` 캔버스로 유지(`⌨️ 타이핑` 전환 + `🖋️ 펜 전용 ON` 손바닥 무시 + `localStorage` 벡터 저장), Wi-Fi 로컬 연결 UI는 제거.
- `exam-drill-app`과 동일하게 `main` 브랜치 + `.github/workflows/{ci,pages}.yml`로 `./public` GitHub Pages 배포 구성.

## 3. 변경된 파일
- `.github/workflows/{ci,pages}.yml`, `.gitattributes`, `.gitignore`, `HANDOFF.md`
- `scripts/serve.mjs`, `public/index.html`, `public/js/app.js` (Wi-Fi 태블릿 연결 기능 제거)

## 4. 막힌 문제 / 주의사항
- `origin`: `https://github.com/ryan2657-cloud/ice-essay-drill.git` (원격 저장소 생성 후 `git push -u origin main` 및 Pages Source `GitHub Actions` 설정 필요).
- `10_p202_저압EGR_배관구성도.png` 원본 슬라이드 하단 오타 주의 배지 자동 표시됨.

## 5. 다음 할 일
1. GitHub에서 `ryan2657-cloud/ice-essay-drill` 빈 저장소 생성 후 `main` 푸시 및 Pages 배포 확인.
