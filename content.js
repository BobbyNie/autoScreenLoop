// Content Script - 用于页面内容控制和全屏管理

class ContentScreenController {
    constructor() {
        this.isMonitoringScreen = false;
        this.init();
    }

    init() {
        // 监听来自background的消息
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            switch (message.type) {
                case 'enterFullscreen':
                    this.enterFullscreen();
                    break;
                case 'exitFullscreen':
                    this.exitFullscreen();
                    break;
                case 'setMonitoringMode':
                    this.setMonitoringMode(message.enabled);
                    break;
            }
        });

        // 检查是否是监控屏幕窗口
        this.checkIfMonitoringWindow();
        
        // 监听全屏变化
        document.addEventListener('fullscreenchange', () => {
            this.handleFullscreenChange();
        });

        // 防止用户意外退出全屏
        document.addEventListener('keydown', (e) => {
            if (this.isMonitoringScreen) {
                this.handleKeyDown(e);
            }
        });

        // 监听窗口焦点变化
        window.addEventListener('focus', () => {
            if (this.isMonitoringScreen) {
                this.ensureFullscreen();
            }
        });
    }

    async checkIfMonitoringWindow() {
        try {
            // 检查当前窗口是否是监控窗口
            const response = await chrome.runtime.sendMessage({ 
                type: 'checkIfMonitoringWindow',
                url: window.location.href 
            });
            
            if (response && response.isMonitoringWindow) {
                this.setMonitoringMode(true);
            }
        } catch (error) {
            // 忽略错误，可能是在非插件页面
        }
    }

    setMonitoringMode(enabled) {
        this.isMonitoringScreen = enabled;
        
        if (enabled) {
            this.setupMonitoringMode();
        } else {
            this.cleanupMonitoringMode();
        }
    }

    setupMonitoringMode() {
        // 应用监控屏幕样式
        this.applyMonitoringStyles();
        
        // 进入全屏
        this.enterFullscreen();
        
        // 隐藏鼠标光标（延迟执行）
        setTimeout(() => {
            this.hideCursor();
        }, 2000);

        // 禁用右键菜单
        document.addEventListener('contextmenu', this.preventContextMenu);
        
        // 禁用文本选择
        document.addEventListener('selectstart', this.preventSelection);
        
        // 监听页面加载完成
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => {
                this.optimizeForMonitoring();
            });
        } else {
            this.optimizeForMonitoring();
        }
    }

    cleanupMonitoringMode() {
        // 移除监控模式样式
        this.removeMonitoringStyles();
        
        // 显示鼠标光标
        this.showCursor();
        
        // 恢复右键菜单
        document.removeEventListener('contextmenu', this.preventContextMenu);
        
        // 恢复文本选择
        document.removeEventListener('selectstart', this.preventSelection);
    }

    applyMonitoringStyles() {
        // 创建或更新监控样式
        let styleElement = document.getElementById('monitoring-screen-styles');
        if (!styleElement) {
            styleElement = document.createElement('style');
            styleElement.id = 'monitoring-screen-styles';
            document.head.appendChild(styleElement);
        }

        styleElement.textContent = `
            /* 监控屏幕样式 */
            * {
                -webkit-user-select: none !important;
                -moz-user-select: none !important;
                -ms-user-select: none !important;
                user-select: none !important;
            }
            
            body {
                overflow: hidden !important;
                margin: 0 !important;
                padding: 0 !important;
                background: #000 !important;
                cursor: none !important;
            }
            
            html {
                overflow: hidden !important;
                background: #000 !important;
            }
            
            /* 隐藏滚动条 */
            ::-webkit-scrollbar {
                display: none !important;
            }
            
            /* 确保内容填满屏幕 */
            body > * {
                max-width: 100vw !important;
                max-height: 100vh !important;
            }
            
            /* 隐藏可能的UI元素 */
            .header, .footer, .navigation, .sidebar, .menu {
                display: none !important;
            }
            
            /* 视频元素优化 */
            video {
                width: 100vw !important;
                height: 100vh !important;
                object-fit: cover !important;
            }
            
            /* iframe优化 */
            iframe {
                width: 100vw !important;
                height: 100vh !important;
                border: none !important;
            }
        `;
    }

    removeMonitoringStyles() {
        const styleElement = document.getElementById('monitoring-screen-styles');
        if (styleElement) {
            styleElement.remove();
        }
    }

    enterFullscreen() {
        if (!document.fullscreenElement) {
            if (document.documentElement.requestFullscreen) {
                document.documentElement.requestFullscreen().catch(err => {
                    console.log('无法进入全屏模式:', err);
                });
            }
        }
    }

    exitFullscreen() {
        if (document.fullscreenElement) {
            if (document.exitFullscreen) {
                document.exitFullscreen().catch(err => {
                    console.log('无法退出全屏模式:', err);
                });
            }
        }
    }

    ensureFullscreen() {
        if (this.isMonitoringScreen && !document.fullscreenElement) {
            setTimeout(() => {
                this.enterFullscreen();
            }, 100);
        }
    }

    handleFullscreenChange() {
        if (this.isMonitoringScreen && !document.fullscreenElement) {
            // 监控屏幕意外退出全屏，尝试重新进入
            setTimeout(() => {
                this.enterFullscreen();
            }, 500);
        }
    }

    handleKeyDown(e) {
        // 在监控模式下禁用某些按键
        const disabledKeys = [
            'F11', // 全屏切换
            'Escape', // 退出全屏
            'F5', // 刷新
            'F12', // 开发者工具
        ];

        if (disabledKeys.includes(e.key) || 
            (e.ctrlKey && ['r', 'R', 'w', 'W', 't', 'T'].includes(e.key))) {
            e.preventDefault();
            e.stopPropagation();
            return false;
        }
    }

    hideCursor() {
        document.body.style.cursor = 'none';
        document.documentElement.style.cursor = 'none';
    }

    showCursor() {
        document.body.style.cursor = '';
        document.documentElement.style.cursor = '';
    }

    preventContextMenu(e) {
        e.preventDefault();
        return false;
    }

    preventSelection(e) {
        e.preventDefault();
        return false;
    }

    optimizeForMonitoring() {
        // 优化页面以适合监控显示
        
        // 移除可能的广告和弹窗
        this.removeAdsAndPopups();
        
        // 优化视频播放
        this.optimizeVideoPlayback();
        
        // 自动播放媒体内容
        this.autoplayMedia();
        
        // 禁用页面跳转确认
        this.disableNavigationConfirm();
    }

    removeAdsAndPopups() {
        // 常见的广告和弹窗选择器
        const adSelectors = [
            '.ad', '.ads', '.advertisement', '.banner',
            '.popup', '.modal', '.overlay', '.lightbox',
            '[id*="ad"]', '[class*="ad"]', '[id*="popup"]',
            '.cookie-notice', '.cookie-banner'
        ];

        adSelectors.forEach(selector => {
            try {
                const elements = document.querySelectorAll(selector);
                elements.forEach(el => {
                    if (el && el.parentNode) {
                        el.style.display = 'none';
                    }
                });
            } catch (e) {
                // 忽略选择器错误
            }
        });
    }

    optimizeVideoPlayback() {
        const videos = document.querySelectorAll('video');
        videos.forEach(video => {
            video.muted = true; // 静音播放
            video.loop = true; // 循环播放
            video.autoplay = true; // 自动播放
            video.controls = false; // 隐藏控制条
            
            // 尝试播放
            video.play().catch(() => {
                // 忽略播放失败
            });
        });
    }

    autoplayMedia() {
        // 自动播放音频（静音）
        const audios = document.querySelectorAll('audio');
        audios.forEach(audio => {
            audio.muted = true;
            audio.autoplay = true;
            audio.loop = true;
            audio.play().catch(() => {});
        });

        // 点击播放按钮
        setTimeout(() => {
            const playButtons = document.querySelectorAll(
                'button[aria-label*="play"], button[title*="play"], ' +
                '.play-button, .btn-play, [class*="play"]'
            );
            playButtons.forEach(btn => {
                if (btn.offsetParent !== null) { // 确保按钮可见
                    btn.click();
                }
            });
        }, 1000);
    }

    disableNavigationConfirm() {
        // 禁用页面离开确认
        window.onbeforeunload = null;
        
        // 移除现有的beforeunload监听器
        const newWindow = window.constructor();
        for (let prop in window) {
            if (prop.startsWith('onbeforeunload')) {
                try {
                    window[prop] = null;
                } catch (e) {
                    // 忽略只读属性
                }
            }
        }
    }
}

// 初始化内容脚本控制器
const contentController = new ContentScreenController();

// 页面可见性变化处理
document.addEventListener('visibilitychange', () => {
    if (contentController.isMonitoringScreen && !document.hidden) {
        // 页面重新可见时确保全屏
        setTimeout(() => {
            contentController.ensureFullscreen();
        }, 100);
    }
});

// 窗口大小变化处理
window.addEventListener('resize', () => {
    if (contentController.isMonitoringScreen) {
        // 确保内容适应新的窗口大小
        contentController.optimizeForMonitoring();
    }
});