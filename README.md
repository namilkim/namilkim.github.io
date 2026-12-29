# Namil Kim 개인 홈페이지

Jekyll 3.10(`github-pages`)으로 만든 정적 사이트입니다. 내용은 대부분 `_data/`의 파일 세 개에서 고칩니다.

| 바꿀 내용 | 파일 |
|---|---|
| 이름, 직위, 이메일, 소개문, 연구실·외부 프로필 링크, 공저자 링크 | `_data/profile.yml` |
| 논문과 진행 연구 | `_data/research.yml` |
| 홈의 네 질문, 설명, 연결할 논문 | `_data/topics.yml` |
| CV | `assets/pdf/Namil_Kim_CV.pdf` |
| 사진 | `assets/media/prof_pic.jpg` |
| 홈의 Contact 문장(영문·국문) | `index.html` |

상단 메뉴의 이름, 하단 정보, 페이지 제목과 검색 설명은 `profile.yml`에서 자동으로 만들어집니다. 편수와 연도 구분도 자동입니다.

## 로컬 확인

```sh
bundle install
bundle exec jekyll serve
```

## 논문 추가

`_data/research.yml`의 `published:` 아래에 한 번만 입력합니다. 같은 연도 안에서는 파일에 적은 순서대로 보입니다.

```yaml
    - id: paper-short-name-2027
      title: "Paper title"
      selected: true
      year: 2027
      authors: ["Namil Kim*", "Coauthor Name"]
      journal: "Research Policy (FT50)"
      url: "https://doi.org/10.0000/example"
      awards:
        - status: "Finalist"
          name: "Best Paper Award, Conference 2026"
      presentations:
        - year: 2026
          event: "Conference name"
      notes:
        - label: "Media coverage"
          text: "Media name"
      abstract: "Published abstract, word for word."
```

- 출판 논문의 필수 항목은 `id`, `title`, `year`, `authors`, `journal`, `url`, `abstract`입니다. 영문 초록 전문을 입력합니다. 나머지는 없으면 지웁니다.
- `id`는 논문의 영구 주소(`#paper-...`)입니다. 제목을 고치거나 DOI를 넣을 때에도 그대로 유지합니다. 이전 시안과 운영 주소를 보호하는 `_tools/permanent-ids.txt`는 기존 기록용입니다. 새 논문을 올릴 때 수정할 필요가 없습니다.
- Selected 목록에는 `selected: true`인 논문만 나옵니다. `journal`의 괄호 표기는 화면 표시용이며 목록에 영향을 주지 않습니다.
- 국내 학술지는 `korean_journal: true`를 넣습니다. 초록이 두 부분이면 `managerial_label`과 `managerial_abstract`를 함께 씁니다.
- 진행 연구는 `in_progress:` 아래에 `year`, `journal`, `selected` 없이 적습니다. 초록은 공개한 연구에만 입력합니다. 발표에 `short_name: "ICIS"`를 넣으면 저자 아래에 `ICIS 2026`처럼 보입니다.
- 진행 연구가 출판되면 `id`를 그대로 둔 채 `published:`로 옮기고 연도, 저널, 링크, 초록을 채웁니다.
- 홈에 보일 논문을 바꾸려면 `topics.yml`의 `papers`에서 `id`와 쉬운 설명 `finding`을 함께 고칩니다.

## CV와 사진 교체

- **CV**는 같은 파일명으로 교체합니다. PC의 PDF.js와 모바일의 Reading view가 이 파일 하나를 읽습니다. 텍스트 선택이 가능한 한 단짜리 PDF가 가장 적합합니다. 논문 목록은 CV 원본과 별도로 관리합니다.
- **사진**은 같은 파일명의 JPEG로 교체하면 됩니다. 표시 영역은 세로 3:4입니다. 가로 660px 이상을 권합니다. 다른 비율이면 표시 영역에 맞게 가장자리가 잘리므로 얼굴이 잘 보이는지 확인하세요.
- 배포할 때 사진의 작은 WebP 사본이 자동으로 만들어집니다. 원본은 바뀌지 않습니다. 로컬에서는 `ruby _tools/portrait.rb`로 만들 수 있고, 사본이 없거나 원본보다 오래되면 원본이 표시됩니다.

## 검사

```sh
bundle exec ruby _tools/check.rb source
bundle exec jekyll build
bundle exec ruby _tools/check.rb site
```

`source`는 누락 항목, 중복·삭제된 주소, 홈의 네 질문과 논문 연결, 사진, CV 텍스트를 봅니다. `site`는 생성된 페이지의 중복 id, 내부 링크와 위치, 목록 편수, 홈의 초록 링크, 소스 파일 노출을 봅니다. CV 텍스트 검사에는 `pdftotext`가 필요합니다(macOS에서 `brew install poppler`, WebP 사본은 `brew install webp`). 외부 링크는 검사하지 않습니다.

하위 경로에서 확인할 때는 두 명령에 같은 경로를 줍니다.

```sh
bundle exec jekyll build --baseurl /preview
bundle exec ruby _tools/check.rb site --baseurl /preview
```

## GitHub Pages 배포

- 처음 전환할 때 저장소의 **Settings → Pages → Build and deployment → Source → GitHub Actions**를 한 번 선택합니다. 기존 `gh-pages` 브랜치는 이 작업이 덮어쓰지 않습니다. GitHub Pages 환경이 기본 브랜치에서의 배포를 허용하는지도 확인합니다.
- 이후에는 변경 파일을 커밋하고 기본 브랜치에 반영합니다. `.github/workflows/deploy.yml`이 입력 자료 검사, 사진 최적화, 운영 빌드, 루트와 하위 경로의 링크 검사를 차례로 실행합니다. PR에서는 검사만 실행합니다.
- **Actions → Build and deploy**에서 배포 결과를 확인합니다. 처음 전환한 뒤에는 홈, 과거 논문 링크, 모바일 CV와 GA4 실시간 수집을 확인합니다. 전환 직후 문제가 생기면 게시 출처를 기존 `gh-pages` 브랜치 루트로 되돌릴 수 있습니다.

방문 통계는 운영 빌드를 설정된 HTTPS 도메인에서 열 때만 전송합니다. [GitHub Pages 배포 공식 안내](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## 이전 주소 호환

기존 al-folio에서 사용한 논문 목록 주소는 `/research/`입니다. 아래 주소의 #과 ?list= 처리는 JavaScript가 활성화된 브라우저에서 작동합니다. 옛 BibTeX 키 14개는 `research.yml`의 `aliases`에서 관리합니다.

| 주소 | 이동하는 곳 |
|---|---|
| `/research/` | Selected |
| `/research/#choi2025AIGo` | 해당 논문의 초록 |
| `/research/?list=progress` | Work in Progress |
| `/research/?list=all`, `?list=published` | All |
| `/publications/` | 호환용 별칭으로 All을 엽니다. |
| `/cv/` | CV 뷰어 |

휴대전화 읽기 화면은 PDF에서 본문과 소제목을 추출합니다. 다음에 서식이나 단 수를 바꾸면 휴대전화에서도 다시 확인합니다. PDF 원문은 Original PDF에서 열 수 있습니다.
