#!/bin/sh
# Biên dịch báo cáo: pdflatex -> bibtex -> chia nhóm tài liệu tham khảo -> pdflatex x2
set -e
cd "$(dirname "$0")"
pdflatex -interaction=nonstopmode main.tex > /dev/null || true
bibtex main
PYTHONIOENCODING=utf-8 python tach_tltk.py
pdflatex -interaction=nonstopmode main.tex > /dev/null || true
pdflatex -interaction=nonstopmode main.tex > /dev/null || true
grep -nE "^!" main.log | head -20 || true
grep -E "undefined|Output written" main.log | sort -u | head -20 || true
