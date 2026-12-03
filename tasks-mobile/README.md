# Задачи (Alcity Stroy) — мобильное приложение

Expo / React Native, работает с сервером `../tasks-app/server/Code.gs` (Google Apps Script).

## Сервер
1. Новый проект на script.google.com → вставить `tasks-app/server/Code.gs` → запустить `setup`.
2. Развернуть как веб-приложение (выполнять от: Я, доступ: Все) → скопировать URL `/exec`.
3. Первый вход: логин `admin`, PIN `1234` (сразу сменить в «Профиле»). Адрес `/exec` вводится на экране входа.

## Сборка
```
npm i -g eas-cli && eas login        # аккаунт expo.dev (бесплатный)
cd tasks-mobile && eas init
eas build -p android --profile android   # APK, ссылка для установки
eas build -p ios --profile ios           # нужен Apple Developer (99 $/год)
```
iPhone: перед сборкой `eas device:create` (регистрация UDID), установка по ссылке (Ad Hoc).
