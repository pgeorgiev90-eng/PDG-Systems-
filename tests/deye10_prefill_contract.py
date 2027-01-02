import sys, re

html = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r'<form[^>]*id=["\']contactForm["\'][^>]*>(.*?)</form>', html, re.S)
assert m, "form#contactForm not found"
f = m.group(1)

for s in [
    'name="name" required maxlength="160"',
    'name="email" type="email" required maxlength="190"',
    'name="message" required maxlength="3000"',
    'name="website" tabindex="-1"',
    'Запитване за комплект Deye 10 kW за моя покрив.',
    'Населено място:',
    'Вид покрив и приблизителна площ:',
    'Монтаж и/или финансиране:',
    'Допълнителни подробности:',
]:
    assert s in f, f"missing: {s}"

assert "телефон за връзка по желание" not in f, "forbidden substring found"

print("PASS")
