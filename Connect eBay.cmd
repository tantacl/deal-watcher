@echo off
title Connect eBay
cd /d "%~dp0"
call bun.cmd run connect ebay
pause
