# thinking-selector

Pi에서 현재 모델이 지원하는 추론 수준을 선택합니다. [확장을 연결](../../README.md#로컬에서-사용하기)한 뒤 `Ctrl+Shift+L`을 눌러 선택창을 엽니다.

![Thinking Level 선택창에서 현재 수준 medium에 체크가 표시되고 화살표가 high를 가리키는 모습](../../docs/screenshots/thinking-selector.png)

방향키로 이동하거나 수준 이름을 입력해 검색하세요. 위 화면에서 `Enter`를 누르면 현재 세션만 `high`로 바뀝니다. `Ctrl+S`를 누르면 기본값으로도 저장합니다. 변경하지 않고 닫으려면 `Esc`를 누르세요.

## 빠르게 전환하기

모델이 `medium`과 `high`를 모두 지원하면 `Shift+Tab`으로 두 수준을 오갈 수 있습니다. Pi의 기본 단축키와 충돌하지 않도록 `~/.pi/agent/keybindings.json`의 기존 설정에 다음 항목을 추가하세요.

```json
{
  "app.thinking.cycle": []
}
```
