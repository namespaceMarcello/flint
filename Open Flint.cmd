@echo off
title Flint
chcp 65001 > nul
cd /d "%~dp0"
node start.mjs %*
pause
