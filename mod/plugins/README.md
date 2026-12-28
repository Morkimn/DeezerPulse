# Площадка плагинов CleanDeezer

Здесь можно создавать собственные модули в формате **папки с манифестом** (по принципу PulseSync SDK, но без внешних сборщиков и автозагрузок).

## Структура плагина

Создайте папку `mod/plugins/my-plugin/` с двумя файлами:

### 1. `manifest.json`
```json
{
  "id": "my-plugin",
  "name": "Мой плагин",
  "version": "1.0.0",
  "description": "Краткое описание плагина",
  "permissions": ["net:api.deezer.com"]
}
```
* `permissions`: список разрешённых доменов вида `"net:example.com"` (если плагину нужен доступ к сети через `CD.net.json`).

### 2. `index.js`
```js
CD.register({
  id: manifest.id,
  title: manifest.name,
  description: manifest.description,
  defaultEnabled: true,
  settingsSchema: [
    { key: "my:flag", type: "toggle", label: "Включить опцию", default: true },
    { key: "my:value", type: "range", label: "Интенсивность", min: 0, max: 100, step: 5, unit: "%", default: 50 }
  ],
  setup(CD) {
    CD.log("Плагин запущен, значение:", CD.getSetting("my:value", 50));
  },
  teardown(CD) {
    CD.log("Плагин остановлен");
  }
});
```

После добавления плагина выполните `npm.cmd run mod -- build` и перезагрузите окно Deezer (`Ctrl + R`).
Настройки из `settingsSchema` автоматически появятся в меню **Профиль → Настройки CleanDeezer → Модули**.
