import sys, re

src = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r'<form id="contactForm"[^>]*>.*?</form>', src, re.S)
assert m, "contactForm not found"
f = m.group(0)
assert 'action="/api/contact-enquiries.php"' in f, "wrong action"
assert 'method="post"' in f, "wrong method"
assert f.count('name="phone"') == 1, "phone count != 1"
assert '<label for="phone">Телефон</label><input id="phone" name="phone" type="tel" required maxlength="40" autocomplete="tel">' in f, "phone markup mismatch"
print("PASS")
