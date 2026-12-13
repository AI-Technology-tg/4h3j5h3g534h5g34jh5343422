# Mi-Bend-Clear

Программа для **своей** Xiaomi Smart Band 8 Active (модель `M2302B1`): найти ленту по Bluetooth LE, войти ключом из своего Mi Fitness и залить **оригинальный** файл прошивки.

Запись чужой прошивки или обрыв на середине может сделать ленту немой. Команда `flash` без `--yes` ничего не пишет.

Здесь нет ни ключа Xiaomi, ни файла прошивки. Их подставляете вы. На этой машине живой ленты не было: протокол прогнан на симуляторе, который отвечает теми же кадрами.

## Что нужно

- Python 3.11+
- Bluetooth-адаптер
- пакеты `bleak` и `cryptography`
- ключ авторизации **этой** ленты, 16 байт (32 hex-символа), из своего спаривания с Mi Fitness
- оригинальный файл прошивки именно Band 8 Active

Ключ лежит в данных приложения Mi Fitness после обычного спаривания (`encrypt_key` / `auth_key`). Как его достать из **своего** телефона, описано у [Gadgetbridge](https://gadgetbridge.org/basics/pairing/huami-xiaomi-server/). После снятия ключа приложение лучше остановить, иначе оно забирает ленту себе. Сброс ленты этот ключ сжигает.

## Установка

```bash
cd Mi-Bend-Clear
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python3 -m unittest discover -s tests -v
```

## Команды

```bash
python3 -m mibendclear scan
python3 -m mibendclear info --mac AA:BB:CC:DD:EE:FF --key-file authkey.txt
python3 -m mibendclear check --firmware Band8Active.bin
python3 -m mibendclear flash --config config.local --firmware Band8Active.bin --dry-run
python3 -m mibendclear flash --config config.local --firmware Band8Active.bin --yes
```

`config.local` — копия `config.example` со своими `mac` и `key`. В журнал ключ не пишется, только короткий отпечаток SHA-256.

Перед записью программа сверяет модель (`M2302B1`), заряд (не ниже 30%) и заголовок файла. Циферблат (`5A A5`) и ZIP она не отправляет. Если заголовок незнаком, нужен явный `--fw-version` и `--allow-unknown-firmware`: известный шаблон заголовка в открытых прошивальщиках проверялся на другом браслете того же семейства, не на каждом файле Active.

## Как устроена передача

Band 8 Active говорит тем же protobuf-протоколом, что Xiaomi Smart Band 8:

1. Сервис `FE95`, характеристики `0051` (ответы), `0052` (команды), `0055` (файл).
2. Вход: обмен nonce по 16 байт, HMAC-SHA256 с меткой `miwear-auth`, дальше AES-CCM с тегом 4 байта.
3. Команда установки: тип 2, подтип 5, версия и MD5 файла.
4. Загрузка: тип 22, тип файла 32 (прошивка), куски с CRC32.

Пока лента сама не перезагрузится, её лучше не уносить от компьютера.
