"""Imaginile de pe cartonasele cu raspunsuri. Fiecare fisier de aici e un subiect si isi spune singur imaginile, in PICTURES."""
import importlib
import pkgutil


def pictures():
    """numele imaginii -> (subiectul, ce o face, vederea), din toate fisierele care au PICTURES"""
    out = {}
    for found in pkgutil.iter_modules(__path__):
        subject = importlib.import_module(f'{__name__}.{found.name}')
        for name, (make, view) in getattr(subject, 'PICTURES', {}).items():
            assert name not in out, f'imagine descrisa de doua ori: {name}'
            out[name] = (found.name, make, view)
    return out
