@echo off
title Cashflow & Invest FX Mobile App
cd /d "%~dp0"
echo Starting Cashflow & Invest FX Mobile App...
start "" http://localhost:3080
node server.js
pause
