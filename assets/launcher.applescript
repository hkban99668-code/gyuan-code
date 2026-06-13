-- 双击「Gyuan Code.app」→ 选工作目录 → 在新终端窗口启动 gyuan
on run
	set homePath to POSIX path of (path to home folder)
	set targetFolder to homePath
	try
		set chosen to choose folder with prompt "选择 Gyuan Code 的工作目录（你的项目文件夹）："
		set targetFolder to POSIX path of chosen
	on error number -128
		-- 用户点了取消：直接用主目录启动
		set targetFolder to homePath
	end try
	set launchCmd to "bash " & quoted form of (homePath & ".gyuan/launch.sh") & " " & quoted form of targetFolder
	tell application "Terminal"
		activate
		do script launchCmd
	end tell
end run
