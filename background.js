class BackgroundScreenManager {
    constructor() {
        this.screens = [];
        this.screenWindows = new Map(); // 存储每个屏幕的窗口ID
        this.screenTimers = new Map(); // 存储每个屏幕的定时器
        this.init();
    }

    async init() {
        await this.loadScreens();
        this.setupMessageListeners();
        
        // 监听窗口关闭事件
        chrome.windows.onRemoved.addListener((windowId) => {
            this.handleWindowClosed(windowId);
        });
        
        // 监听标签页更新事件
        chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
            if (changeInfo.status === 'complete') {
                this.handleTabLoaded(tabId, tab);
            }
        });
    }

    async loadScreens() {
        const result = await chrome.storage.local.get(['screens']);
        this.screens = result.screens || [];
    }

    setupMessageListeners() {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            switch (message.type) {
                case 'updateScreens':
                    this.screens = message.screens;
                    break;
                    
                case 'startScreen':
                    this.startScreen(message.screenId);
                    break;
                    
                case 'pauseScreen':
                    this.pauseScreen(message.screenId);
                    break;
                    
                case 'stopScreen':
                    this.stopScreen(message.screenId);
                    break;
                    
                case 'updateInterval':
                    this.updateScreenInterval(message.screenId, message.interval);
                    break;
                    
                case 'getStatus':
                    sendResponse({ screens: this.getScreensStatus() });
                    break;
            }
        });
    }

    async startScreen(screenId) {
        const screen = this.screens.find(s => s.id === screenId);
        if (!screen || screen.urls.length === 0) return;

        // 停止现有的轮播
        this.stopScreen(screenId);

        try {
            // 创建新窗口用于全屏显示
            const window = await chrome.windows.create({
                url: screen.urls[0],
                type: 'normal',
                state: 'fullscreen',
                focused: true
            });

            this.screenWindows.set(screenId, window.id);
            screen.status = 'running';
            screen.currentUrlIndex = 0;

            // 确保窗口置顶和全屏
            await this.ensureWindowTopmost(window.id);

            // 启动轮播定时器（只有多个URL时才启动）
            if (screen.urls.length > 1) {
                this.startRotationTimer(screenId);
            }
            
            // 通知popup更新状态
            this.notifyStatusUpdate(screenId);
            
        } catch (error) {
            console.error('启动屏幕失败:', error);
            screen.status = 'stopped';
        }
    }

    pauseScreen(screenId) {
        const screen = this.screens.find(s => s.id === screenId);
        if (!screen) return;

        // 清除定时器但保持窗口
        if (this.screenTimers.has(screenId)) {
            clearInterval(this.screenTimers.get(screenId));
            this.screenTimers.delete(screenId);
        }

        screen.status = 'paused';
        this.notifyStatusUpdate(screenId);
    }

    async stopScreen(screenId) {
        const screen = this.screens.find(s => s.id === screenId);
        if (!screen) return;

        // 清除定时器
        if (this.screenTimers.has(screenId)) {
            clearInterval(this.screenTimers.get(screenId));
            this.screenTimers.delete(screenId);
        }

        // 关闭窗口
        if (this.screenWindows.has(screenId)) {
            try {
                await chrome.windows.remove(this.screenWindows.get(screenId));
            } catch (error) {
                // 窗口可能已经被用户关闭
            }
            this.screenWindows.delete(screenId);
        }

        screen.status = 'stopped';
        this.notifyStatusUpdate(screenId);
    }

    startRotationTimer(screenId) {
        const screen = this.screens.find(s => s.id === screenId);
        if (!screen || screen.urls.length <= 1) return;

        // 清除现有定时器
        if (this.screenTimers.has(screenId)) {
            clearInterval(this.screenTimers.get(screenId));
        }

        const timer = setInterval(async () => {
            await this.rotateToNextUrl(screenId);
        }, screen.interval * 1000);

        this.screenTimers.set(screenId, timer);
    }

    async rotateToNextUrl(screenId) {
        const screen = this.screens.find(s => s.id === screenId);
        const windowId = this.screenWindows.get(screenId);
        
        if (!screen || !windowId || screen.status !== 'running') return;

        try {
            // 切换到下一个URL
            screen.currentUrlIndex = (screen.currentUrlIndex + 1) % screen.urls.length;
            const nextUrl = screen.urls[screen.currentUrlIndex];

            // 确保窗口置顶
            await this.ensureWindowTopmost(windowId);

            // 获取窗口中的活动标签页
            const tabs = await chrome.tabs.query({ windowId: windowId, active: true });
            if (tabs.length > 0) {
                await chrome.tabs.update(tabs[0].id, { url: nextUrl });
                
                // 确保标签页激活和窗口聚焦
                await chrome.tabs.update(tabs[0].id, { active: true });
                await chrome.windows.update(windowId, { focused: true });
            }

            // 通知popup更新状态
            this.notifyStatusUpdate(screenId);
            
        } catch (error) {
            console.error('轮播切换失败:', error);
            // 如果切换失败，可能窗口已关闭，停止屏幕
            this.stopScreen(screenId);
        }
    }

    async updateScreenInterval(screenId, interval) {
        const screen = this.screens.find(s => s.id === screenId);
        if (!screen) return;

        screen.interval = interval;

        // 如果屏幕正在运行，重新启动定时器和倒计时
        if (screen.status === 'running') {
            if (this.screenTimers.has(screenId)) {
                clearInterval(this.screenTimers.get(screenId));
                this.screenTimers.delete(screenId);
            }
            
            // 重新启动轮播定时器
            if (screen.urls.length > 1) {
                this.startRotationTimer(screenId);
                
                // 更新当前页面的倒计时显示
                const windowId = this.screenWindows.get(screenId);
                if (windowId) {
                    const tabs = await chrome.tabs.query({ windowId: windowId, active: true });
                    if (tabs.length > 0) {
                        chrome.scripting.executeScript({
                            target: { tabId: tabs[0].id },
                            func: this.injectCountdown,
                            args: [screen.interval, screen.urls.length, screen.currentUrlIndex]
                        }).catch(() => {});
                    }
                }
            }
        }
    }

    handleWindowClosed(windowId) {
        // 查找被关闭的窗口对应的屏幕
        for (const [screenId, winId] of this.screenWindows.entries()) {
            if (winId === windowId) {
                this.stopScreen(screenId);
                break;
            }
        }
    }

    async handleTabLoaded(tabId, tab) {
        // 当标签页加载完成时，确保全屏显示
        for (const [screenId, windowId] of this.screenWindows.entries()) {
            const tabs = await chrome.tabs.query({ windowId: windowId });
            if (tabs.some(t => t.id === tabId)) {
                // 确保窗口置顶和全屏
                await this.ensureWindowTopmost(windowId);
                
                // 注入全屏脚本和倒计时
                chrome.scripting.executeScript({
                    target: { tabId: tabId },
                    func: this.enterFullscreen
                }).catch(() => {
                    // 忽略注入失败的情况
                });

                // 注入倒计时显示
                const screen = this.screens.find(s => s.id === screenId);
                if (screen && screen.urls.length > 1) {
                    chrome.scripting.executeScript({
                        target: { tabId: tabId },
                        func: this.injectCountdown,
                        args: [screen.interval, screen.urls.length, screen.currentUrlIndex]
                    }).catch(() => {
                        // 忽略注入失败的情况
                    });
                }
            }
        }
    }

    // 注入到页面的全屏函数
    enterFullscreen() {
        if (document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().catch(() => {});
        }
        
        // 隐藏滚动条和其他UI元素
        const style = document.createElement('style');
        style.textContent = `
            body { 
                overflow: hidden !important; 
                margin: 0 !important; 
                padding: 0 !important; 
            }
            html { 
                overflow: hidden !important; 
            }
        `;
        document.head.appendChild(style);
    }

    // 注入倒计时显示
    injectCountdown(interval, totalUrls, currentIndex) {
        // 移除现有的倒计时
        const existingCountdown = document.getElementById('screen-countdown');
        if (existingCountdown) {
            existingCountdown.remove();
        }

        // 创建倒计时容器
        const countdownDiv = document.createElement('div');
        countdownDiv.id = 'screen-countdown';
        countdownDiv.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: rgba(0, 0, 0, 0.8);
            color: white;
            padding: 15px 20px;
            border-radius: 10px;
            font-family: Arial, sans-serif;
            font-size: 16px;
            font-weight: bold;
            z-index: 999999;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
            border: 2px solid #007bff;
            min-width: 200px;
            text-align: center;
        `;

        // 倒计时内容
        countdownDiv.innerHTML = `
            <div style="margin-bottom: 8px; color: #007bff;">屏幕轮播</div>
            <div style="margin-bottom: 5px;">页面 ${currentIndex + 1}/${totalUrls}</div>
            <div style="font-size: 24px; color: #28a745;" id="countdown-timer">${interval}</div>
            <div style="font-size: 12px; color: #ccc; margin-top: 5px;">秒后切换</div>
        `;

        document.body.appendChild(countdownDiv);

        // 启动倒计时
        let timeLeft = interval;
        const timer = setInterval(() => {
            timeLeft--;
            const timerElement = document.getElementById('countdown-timer');
            if (timerElement) {
                timerElement.textContent = timeLeft;
                
                // 最后5秒变红色
                if (timeLeft <= 5) {
                    timerElement.style.color = '#dc3545';
                }
                
                // 倒计时结束
                if (timeLeft <= 0) {
                    clearInterval(timer);
                    // 显示切换提示
                    timerElement.textContent = '切换中...';
                    timerElement.style.color = '#ffc107';
                }
            } else {
                clearInterval(timer);
            }
        }, 1000);

        // 5秒后自动隐藏倒计时（除非是最后几秒）
        setTimeout(() => {
            if (countdownDiv && timeLeft > 10) {
                countdownDiv.style.opacity = '0.3';
            }
        }, 5000);

        // 鼠标悬停显示完整倒计时
        countdownDiv.addEventListener('mouseenter', () => {
            countdownDiv.style.opacity = '1';
        });

        countdownDiv.addEventListener('mouseleave', () => {
            if (timeLeft > 10) {
                countdownDiv.style.opacity = '0.3';
            }
        });
    }

    // 确保窗口置顶
    async ensureWindowTopmost(windowId) {
        try {
            await chrome.windows.update(windowId, {
                focused: true,
                state: 'fullscreen'
            });
        } catch (error) {
            console.error('无法置顶窗口:', error);
        }
    }

    notifyStatusUpdate(screenId) {
        const screen = this.screens.find(s => s.id === screenId);
        if (!screen) return;

        chrome.runtime.sendMessage({
            type: 'statusUpdate',
            screenId: screenId,
            status: {
                status: screen.status,
                currentUrlIndex: screen.currentUrlIndex
            }
        }).catch(() => {
            // 忽略发送失败的情况（popup可能未打开）
        });
    }

    getScreensStatus() {
        return this.screens.map(screen => ({
            id: screen.id,
            status: screen.status,
            currentUrlIndex: screen.currentUrlIndex,
            isWindowOpen: this.screenWindows.has(screen.id)
        }));
    }
}

// 初始化背景脚本管理器
const backgroundManager = new BackgroundScreenManager();

// 插件安装时的初始化
chrome.runtime.onInstalled.addListener(() => {
    console.log('多屏幕监控轮播管理器已安装');
});