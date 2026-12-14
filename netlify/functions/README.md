# Netlify Functions Notice

Эта папка не используется основным деплоем Re-Minko.

Активный путь задан в корневом `netlify.toml`:

```toml
[build]
  functions = "minko-netlify-proxy/netlify/functions"
```

Править runtime-functions нужно в `minko-netlify-proxy/netlify/functions/`.

Старые копии функций из этой папки удалены. Не добавляйте сюда новые изменения, пока `netlify.toml` не будет явно переключён на этот путь.
