# Архитектура и карта кода Сипи

Дата описания: 14 декабря 2026 года. Основа: `main`, коммит `68ded83`.
Названия провайдеров ниже соответствуют поддержанным профилям и настройкам кода;
рабочие значения окружения администратор сверяет отдельно.

## Компоненты

| Компонент | Технология или расположение | Ответственность |
| --- | --- | --- |
| Веб | Next.js 16.4.6, React 19.3.0, TypeScript | Экраны, формы, клиентское состояние и серверный прокси API |
| Сервер | Django 5.2.18 | Вход, права, валидация, переходы задач, данные и интеграции |
| База | PostgreSQL; SQLite локально | Постоянные данные, сессии, история и состояния фоновых заданий |
| Android | `mobile/android/` | Мобильный клиент общей серверной системы |
| ИИ | Cloudflare Workers AI либо локальная Ollama | Генерация ответа или аргументов ограниченного инструмента |
| Речь | GigaAM v3 и обработка аудио на Python | Декодирование записи и получение текста |
| Почта | Настраиваемый Django email backend | Коды, восстановление и подтверждение смены email |
| Файлы | Приватный диск, PostgreSQL или S3 | Содержимое вложений; метаданные связаны с объектами в базе |
| Публикация | GitHub, Vercel либо серверный Compose | Проверки, сборка и выпуск согласованной версии |

Точные версии сборки заданы в [package.json](../../frontend/package.json),
[package-lock.json](../../frontend/package-lock.json),
[requirements.txt](../../backend/requirements.txt) и профильных requirements-файлах.
Для Vercel выбран Python 3.13 в [backend/.python-version](../../backend/.python-version).

## Путь запроса

```mermaid
flowchart LR
    U[Пользователь веба] --> N[Next.js]
    N --> P[Серверный API прокси Next.js]
    P --> D[Django API]
    A[Android через публичный API] --> D
    D --> DB[(PostgreSQL)]
    D --> F[Приватные файлы]
    D --> M[Почтовый сервис]
    D --> AI[Провайдер ИИ]
    D --> S[Обработка речи]
```

Для веба браузер обращается к своему домену. Маршрут
`frontend/src/app/api/[...path]/route.ts` передаёт запрос Django, cookies, Origin
и CSRF заголовок. Внутренний адрес задаётся `DJANGO_API_URL` на серверной стороне.
Прямой доступ браузера к паролю базы или ключу ИИ не требуется.

В JSON API декоратор `endpoint` разбирает запрос, проверяет метод, сессию и ошибку.
`project_for` проверяет доступ к проекту; для изменений используется транзакция
и, где требуется, блокировка проекта. После сохранения клиент получает результат
и/или обновлённый snapshot. Наличие скрытой кнопки не заменяет эти проверки.

Сессия передаётся через Django cookie. Изменяющие запросы требуют CSRF.
`GET /api/bootstrap/` выдаёт начальные доступные данные и CSRF cookie.
Обычная веб-вкладка обновляет snapshot каждые 30 секунд и при возвращении фокуса;
уведомления имеют отдельный опрос. Это не WebSocket обмен.

## Подключения облачного пилота

```mermaid
flowchart LR
    U[Публичный адрес Сипи] --> CF[Cloudflare Worker прокси]
    CF --> V[Vercel Next.js]
    V --> D[Vercel Django service]
    D --> N[(Neon PostgreSQL)]
    D --> AI[Cloudflare Workers AI]
    D --> MAIL[SMTP Яндекса или настроенный почтовый backend]
    D --> G[GigaAM в request режиме]
```

Cloudflare Worker проксирует сайт. Cloudflare Workers AI выполняет модельные
запросы. Это разные функции; наличие прокси не означает наличие R2 bucket.
В [vercel.json](../../vercel.json) Next.js связан с Django внутренним service binding.

Профиль Vercel имеет защиту Production-only: preview без изолированного окружения
останавливается до доступа к базе и миграций. Ошибка `Preview needs an isolated database`
не разрешает подключать PR к рабочей базе или отключать эту проверку.

## Где искать реализацию

| Путь | Что находится внутри |
| --- | --- |
| [frontend/src/app](../../frontend/src/app) | Страницы Next.js, маршруты и прокси `/api/` |
| [frontend/src/features](../../frontend/src/features) | Сценарии auth, profile, projects, tasks, overview, assistant и meetings; маршруты календаря находятся в app |
| [frontend/src/services](../../frontend/src/services) | HTTP клиент и контракт источника данных |
| [frontend/src/providers](../../frontend/src/providers) | Общие данные, состояние интерфейса и тема |
| [frontend/src/types/domain.ts](../../frontend/src/types/domain.ts) | Типы объектов и ответов для веба |
| [backend/config/settings.py](../../backend/config/settings.py) | Настройки окружения, база, почта, хранение и провайдеры |
| [backend/config/urls.py](../../backend/config/urls.py) | Публичная таблица маршрутов Django |
| [backend/tasks/api_urls.py](../../backend/tasks/api_urls.py) | Методы JSON API |
| [backend/tasks/api.py](../../backend/tasks/api.py) | Основные операции, права, валидация и ответы |
| [backend/tasks/forms.py](../../backend/tasks/forms.py) | Общие формы аккаунта и профессии |
| [backend/tasks/models.py](../../backend/tasks/models.py) | Модели и ограничения данных |
| [backend/tasks/migrations](../../backend/tasks/migrations) | История изменения схемы и переноса старых данных |
| [backend/tasks/memberships.py](../../backend/tasks/memberships.py) | Доступные проекты и изменение участия |
| [backend/tasks/workflow.py](../../backend/tasks/workflow.py) | Общие ключи и названия этапов; проверки переходов находятся в `api.move_task` |
| [backend/tasks/serializers.py](../../backend/tasks/serializers.py) | Сериализация объектов и snapshot |
| [backend/tasks/rate_limits.py](../../backend/tasks/rate_limits.py) | Общие серверные счётчики частоты запросов |
| [backend/tasks/assistant_api.py](../../backend/tasks/assistant_api.py) | История, вложения, задания и подтверждение черновиков ИИ |
| [backend/tasks/assistant_service.py](../../backend/tasks/assistant_service.py) | Контекст, инструкции, разбор и сохранение ответа модели |
| [backend/tasks/assistant_actions.py](../../backend/tasks/assistant_actions.py) | Ограниченные инструменты создания и проверка прав перед записью |
| [backend/tasks/assistant_providers.py](../../backend/tasks/assistant_providers.py) | Подключение облачных моделей |
| [backend/tasks/speech_api.py](../../backend/tasks/speech_api.py) | Загрузка, редактирование, повтор и удаление расшифровок |
| [backend/tasks/speech_service.py](../../backend/tasks/speech_service.py) | Декодирование, запуск модели и сохранение транскрипта |
| [backend/tasks/speech_request.py](../../backend/tasks/speech_request.py) | Ограниченное выполнение речи внутри HTTP запроса |
| [backend/tasks/management/commands](../../backend/tasks/management/commands) | Команды worker и установки моделей |
| [backend/tasks/file_uploads.py](../../backend/tasks/file_uploads.py) | Проверки загружаемых вложений |
| [backend/tasks/file_storage.py](../../backend/tasks/file_storage.py) | Хранение байтов файлов в PostgreSQL |
| [mobile/android](../../mobile/android) | Android клиент |

## Какие функции выполняют основные операции

| Сценарий | Основные функции и цепочка |
| --- | --- |
| Вход | `api.auth_login` проверяет пароль, `send_code` и `save_challenge` готовят подтверждение; `auth_verify` проверяет OTP и открывает сессию |
| Начальные данные | `api.bootstrap` вызывает `serializers.snapshot`, который возвращает доступные объекты |
| Создание проекта | `api.projects` проверяет входные данные, создаёт проект, участие и основные колонки |
| Создание задачи | `api.tasks` использует `project_for` и `task_input`, сохраняет задачу и событие, возвращает snapshot |
| Перенос задачи | `api.move_task` проверяет роль, исполнителя, прежний и новый этап, лимит и порядок; сохраняет результат и историю в транзакции |
| Приглашения | `api.invitations` создаёт приглашение по почте; `invitation_detail` или `notifications_api.respond_notification` проверяет принятие |
| Ответ ИИ | `assistant_api.assistant` → `assistant_service.generate_reply` → провайдер → `process_turn`; допустимая запись выполняется через `assistant_actions.execute_creation` |
| Речь в текст | `speech_api.upload` сохраняет запись; request либо worker передаёт её в `speech_service.process_recording`; результат читается через API записи |

Названия функций являются указателями для поиска. Перед изменением читать нужно
весь обработчик вместе с декораторами, проверками прав и обработкой ошибок,
а затем соответствующий набор тестов.

## Основные данные

`WorkspaceUser → Membership → Project → Board → Column → Task` связывает аккаунт,
доступ к проекту, доску и задачу. Исполнители задач хранятся отдельной M2M связью.
`TaskEvent` сохраняет события, `Comment` — обсуждение, `Material` — материалы.
Коллеги и приглашения используют `ColleagueConnection`, `Invitation` и `ProjectInvitation`.

`AssistantThread`, `AssistantTurn`, `AssistantAttachment` и `AssistantWorker`
хранят контекст разговора, состояние задания и вложения. `MeetingRecording`
и `SpeechWorker` относятся к встречам. Для файлов database-профиля есть `FileBlob`.
`RateLimitCounter` хранит ограничения, `EmailChangeChallenge` — подтверждение смены почты.
Полный перечень — [описание моделей](../data-model.md).

Модели не удаляют вместе со старым интерфейсом. Историческая миграция может
ссылаться на прежнее состояние данных и остаётся нужной для существующих баз.

## ИИ помощник

1. API устанавливает владельца задания, режим и выбранный проект.
2. `build_context` получает свежие данные только из доступных проектов и ограничивает
   размер контекста. Содержимое задач, комментариев и файлов считается данными.
3. `generate_reply` выбирает ответ, черновик или подготовку аргументов создания.
4. Ответ модели разбирается по ожидаемой структуре. Модель не выполняет SQL или
   произвольный код и не получает инструмент удаления либо смены владельца.
5. `execute_creation` повторно проверяет реальные права и доступность задания
   перед записью. Повтор и отмена не должны создавать дубликаты.

Облачный текстовый провайдер по умолчанию — Llama 3.3 70B Instruct FP8 Fast;
генерация изображений — FLUX.1 Schnell. Фактические имена берутся из окружения.
Локальная альтернатива — Ollama с Qwen3 и отдельный режим генерации изображений;
качество и стоимость ресурсов у вариантов различаются.

Текст запроса, доступный контекст и выбранные вложения могут передаваться
Cloudflare. Пароли и серверные ключи в контекст не включаются. Для полностью
внутреннего ИИ нужен отдельный выбор модели, ресурсов и проверка интеграции.

## Распознавание речи

Аудио проходит проверку, преобразуется в mono PCM 16 kHz и обрабатывается GigaAM.
Используются готовые веса и интеграционные материалы «Связи»; команда не обучала
эту модель с нуля. Проверка файлов модели и лицензии описана
в [инструкции речи](../deployment/svyaz-meetings.md).

Поддерживаются два способа исполнения:

- `SPEECH_EXECUTION=request`: ограниченная обработка внутри запроса для serverless
  пилота, без постоянно работающего фонового процесса.
- `SPEECH_EXECUTION=worker`: отдельный длительно работающий процесс с общей базой
  и тем же приватным хранилищем. Для разных машин нужна PostgreSQL, не SQLite.

После успешной обработки исходное аудио удаляется, транскрипт остаётся. Файлы
неудачных заданий могут сохраняться для повтора и занимать место. Перед публикацией
результата сервер снова проверяет доступ и актуальность задания.

## Что ещё нужно для общевузовского масштаба

Постраничные методы чтения задач уже существуют, но основной bootstrap по-прежнему
собирает крупный snapshot. Требуются измерение SQL и размеров ответов, догрузка
данных, оптимизация лишних запросов и управление соединениями PostgreSQL.
Общая очередь и кеш на Redis/Valkey в схеме Политеха — предложение, а не уже
подключённая часть текущего приложения.

Запрос мощностей, критерии проверки и границы расчёта находятся
в [плане размещения](polytech-hosting.md).
