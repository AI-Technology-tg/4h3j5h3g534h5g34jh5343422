"""Проверки до первой команды установки. Ошибочный файл кирпичит ленту."""

from __future__ import annotations

from dataclasses import dataclass

from mibendclear.firmware import FirmwareImage


@dataclass(frozen=True)
class FlashPlan:
    reported_model: str
    current_firmware: str
    battery_level: int | None
    image: FirmwareImage
    version: str


@dataclass(frozen=True)
class SafetyIssue:
    code: str
    message: str
    waived: bool


def assess(
    plan: FlashPlan,
    *,
    expected_model: str = "M2302B1",
    min_battery: int = 30,
    min_size: int = 64 * 1024,
    allow_model_mismatch: bool = False,
    allow_low_battery: bool = False,
    allow_same_version: bool = False,
    allow_unknown_firmware: bool = False,
    allow_small_firmware: bool = False,
) -> list[SafetyIssue]:
    issues: list[SafetyIssue] = []
    image = plan.image

    if image.is_watchface:
        issues.append(SafetyIssue(
            "watchface",
            "это циферблат (заголовок 5A A5), а не прошивка. Его нельзя ставить как firmware.",
            False,
        ))
    if image.is_zip:
        issues.append(SafetyIssue(
            "zip",
            "это ZIP. На ленту уходит сам файл образа с заголовком прошивки, не архив. Распакуйте оригинальный образ.",
            False,
        ))

    model = plan.reported_model.strip()
    expected = expected_model.strip()
    model_match = bool(model) and (model.lower() == expected.lower() or expected.lower() in model.lower())
    if not model_match:
        issues.append(SafetyIssue(
            "model",
            f"лента назвала модель {model or 'пусто'}, ожидалась {expected}.",
            allow_model_mismatch,
        ))

    if plan.battery_level is None:
        issues.append(SafetyIssue(
            "battery",
            "часы не сообщили заряд. Ниже примерно 30% обновление часто обрывается.",
            allow_low_battery,
        ))
    elif plan.battery_level < min_battery:
        issues.append(SafetyIssue(
            "battery",
            f"заряд {plan.battery_level}%, для прошивки нужно хотя бы {min_battery}%.",
            allow_low_battery,
        ))

    if not image.recognized_header:
        issues.append(SafetyIssue(
            "header",
            "заголовок файла не похож на прошивку Xiaomi protobuf. Без оригинального образа Band 8 Active запись не начнётся.",
            allow_unknown_firmware,
        ))

    if len(image.data) < min_size:
        issues.append(SafetyIssue(
            "size",
            f"файл {len(image.data)} байт, это меньше {min_size}. Целая прошивка ленты обычно заметно больше.",
            allow_small_firmware,
        ))

    if not plan.version:
        issues.append(SafetyIssue("version", "нет строки версии для команды установки.", False))

    current = plan.current_firmware.strip()
    if current and plan.version and current == plan.version:
        issues.append(SafetyIssue(
            "same",
            f"на ленте уже версия {current}. Повторная установка той же версии часто отклоняется.",
            allow_same_version,
        ))

    return issues


def blocking(issues: list[SafetyIssue]) -> list[SafetyIssue]:
    hard = {"watchface", "zip", "version"}
    return [item for item in issues if item.code in hard or not item.waived]
