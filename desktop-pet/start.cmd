@echo off
rem 桌宠启动器（双击即可）
rem 清掉 ELECTRON_RUN_AS_NODE：某些终端会带上这个变量，
rem 它会让 electron.exe 变成纯 Node 跑，窗口根本不会出现。
set ELECTRON_RUN_AS_NODE=
cd /d "%~dp0"
start "" "node_modules\electron\dist\electron.exe" .
