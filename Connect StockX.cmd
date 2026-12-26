@echo off
title Connect StockX
cd /d "%~dp0"
call bun.cmd run connect stockx
pause
