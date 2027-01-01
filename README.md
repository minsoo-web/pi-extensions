# pi-extensions

Pi 확장 3개를 관리하는 npm workspaces 모노레포입니다. 설치와 검사는 루트에서 하고, Pi에는 필요한 패키지만 연결합니다.

[로컬에서 사용하기](#로컬에서-사용하기) · [검사하기](#검사하기) · [확장 추가하기](#확장-추가하기)

## Rex에서 사용하기

Pi 1.12.0에서 세 확장을 실행하고 `rex capture`로 터미널 화면을 캡처했습니다. 응답과 탭 제목에는 로컬 데모 모델을 사용했습니다.

### [response-ui](packages/response-ui/) · 응답 인용과 코드 복사

전체 화면에서 문단, 목록, 코드 블록에 마우스를 올리면 **[인용]** 버튼이 나타납니다. 누르면 작성 중인 내용 아래에 인용문이 추가됩니다. 코드만 필요하면 **Copy**를 누르세요. 일반 모드에서는 `/quote`로 마지막 응답을 인용할 수 있습니다.

![응답 문단 오른쪽의 인용 버튼과 줄 번호, 구문 강조, Copy 버튼이 있는 TypeScript 코드 블록](docs/screenshots/response-ui.png)

### [rex-tab-title](packages/rex-tab-title/) · 첫 요청으로 탭 이름 변경

Rex에서 새 Pi 세션을 시작하면 첫 요청을 요약해 탭 이름을 바꿉니다. 아래는 같은 탭의 이름을 요청 전후에 `rex window ls`로 확인한 결과입니다. `REX_BLOCK`이 없는 터미널에서는 동작하지 않습니다.

![첫 요청 전에는 Pi였던 Rex 탭 이름이 요청 후 TypeScript 중복 사용자 제거로 바뀐 터미널 출력](docs/screenshots/rex-tab-title.png)

### [thinking-selector](packages/thinking-selector/) · 추론 수준 선택

`Ctrl+Shift+L`로 선택창을 엽니다. `Enter`는 현재 세션에만 적용하고, `Ctrl+S`는 기본값으로 저장합니다. `Shift+Tab`으로 `medium`과 `high`를 전환하려면 Pi의 `app.thinking.cycle` 단축키와 겹치지 않게 설정하세요.

![Thinking Level 선택창에서 현재 기본값 medium에 체크가 표시되고 high에 커서가 놓인 모습](docs/screenshots/thinking-selector.png)

## 로컬에서 사용하기

Node.js 22.19 이상과 Pi가 필요합니다. 아래 명령은 저장소 루트에서 실행합니다.

```sh
npm ci --ignore-scripts
```

한 세션에서만 시험하려면 패키지 경로를 지정합니다. 루트를 지정하면 **세 개 모두** 로드합니다.

```sh
pi --no-extensions -e ./packages/response-ui
# 또는 전체 묶음
pi --no-extensions -e .
```

항상 사용할 확장만 `~/.pi/agent/extensions/`에 연결합니다. 아래 예시는 세 개를 연결하며, 기존 파일이나 링크를 덮어쓰지 않습니다.

```sh
mkdir -p ~/.pi/agent/extensions
for name in response-ui rex-tab-title thinking-selector; do
  dest="$HOME/.pi/agent/extensions/$name"
  if [ ! -e "$dest" ] && [ ! -L "$dest" ]; then
    ln -s "$PWD/packages/$name" "$dest"
  fi
done
```

Pi에서 `/reload`를 실행합니다. 기존 링크가 있다면 `ls -l ~/.pi/agent/extensions`로 연결 대상을 확인하세요. 개별 링크를 사용할 때는 루트를 전역 패키지로 추가하지 마세요.

## 검사하기

Pi 1.12.0에서 확인했습니다. 로드 검사와 단위 테스트는 `pi --version`에 해당하는 로컬 Pi를 사용합니다. 관리형 설치가 아니면 `PI_TEST_PACKAGES`를 `pi-coding-agent`와 `pi-tui`가 있는 디렉터리로 지정하세요. 색상 테스트에는 [One Monokai와 문법 파일](packages/response-ui/README.md#one-monokai)이, 터미널 검사에는 macOS 또는 Linux와 Python 3가 필요합니다.

```sh
npm test                                      # Pi 로드 검사와 단위 테스트
npm run test:pty                              # 터미널에서 세 확장 검사
npm run check                                 # 위 두 검사 모두 실행
npm run check --workspace packages/response-ui # 한 패키지만 검사
```

새로 복제한 저장소에서 `git config --local core.hooksPath .githooks`를 실행하면 `response-ui` 변경을 스테이징한 경우 커밋 전에 해당 단위 테스트를 실행합니다.

## 확장 추가하기

1. `packages/<name>/`에 `index.ts`와 `package.json`을 만듭니다. 패키지 이름은 고유해야 하며 `pi.extensions`에 `./index.ts`를 선언합니다.
2. 루트 `package.json`의 `pi.extensions`에도 `./packages/<name>/index.ts`를 추가합니다. 루트와 패키지를 각각 로드한 결과가 다르면 `npm test`가 실패합니다.
3. 일반 런타임 의존성은 해당 패키지의 `dependencies`에 선언합니다. [Pi가 제공하는 모듈](https://github.com/earendil-works/pi/blob/v1.12.0/packages/coding-agent/docs/packages.md#declare-dependencies)은 `peerDependencies`에 `"*"`로 선언하고 `peerDependenciesMeta`에서 `optional: true`로 지정해 로컬 npm이 별도 사본을 설치하지 않게 합니다.
4. 패키지에 필요한 `test` 또는 `test:pty` 스크립트를 추가하고, 루트에서 `npm install --ignore-scripts`로 `package-lock.json`을 갱신한 뒤 `npm run check`를 실행합니다.

[워크스페이스](https://docs.npmjs.com/cli/v10/using-npm/workspaces/)와 Pi의 로드 목록은 용도가 다릅니다. 전자는 설치·검사 대상을 관리하고, 후자는 Pi가 직접 읽을 진입점만 지정합니다. [ogulcancelik](https://github.com/ogulcancelik/pi-extensions/blob/main/package.json)과 [narumiruna](https://github.com/narumiruna/pi-extensions/blob/main/package.json)의 구성도 이 두 목록을 분리합니다.
