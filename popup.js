class ScreenManager {
    constructor() {
        this.screens = [];
        this.currentScreenForUrl = null;
        this.init();
    }

    async init() {
        await this.loadScreens();
        this.setupEventListeners();
        this.renderScreens();
        this.updateStatus();
    }

    setupEventListeners() {
        // 全局控制按钮
        document.getElementById('startAll').addEventListener('click', () => this.startAllScreens());
        document.getElementById('stopAll').addEventListener('click', () => this.stopAllScreens());
        document.getElementById('addScreen').addEventListener('click', () => this.addScreen());
        
        // 配置导入导出
        document.getElementById('exportConfig').addEventListener('click', () => this.exportConfig());
        document.getElementById('importConfig').addEventListener('click', () => this.importConfig());
        document.getElementById('importFile').addEventListener('change', (e) => this.handleImportFile(e));
        
        // 模态框事件
        document.getElementById('confirmAddUrl').addEventListener('click', () => this.confirmAddUrl());
        document.getElementById('cancelAddUrl').addEventListener('click', () => this.closeModal());
        document.querySelector('.close').addEventListener('click', () => this.closeModal());
        
        // 事件委托处理屏幕控制按钮
        document.getElementById('screensContainer').addEventListener('click', (e) => {
            const action = e.target.dataset.action;
            const screenId = e.target.dataset.screenId;
            const urlIndex = e.target.dataset.urlIndex;
            
            if (!action || !screenId) return;
            
            switch (action) {
                case 'start':
                    this.startScreen(screenId);
                    break;
                case 'pause':
                    this.pauseScreen(screenId);
                    break;
                case 'stop':
                    this.stopScreen(screenId);
                    break;
                case 'add-url':
                    this.showAddUrlModal(screenId);
                    break;
                case 'remove-screen':
                    this.removeScreen(screenId);
                    break;
                case 'remove-url':
                    if (urlIndex !== undefined) {
                        this.removeUrl(screenId, parseInt(urlIndex));
                    }
                    break;
            }
        });
        
        // 事件委托处理间隔输入
        document.getElementById('screensContainer').addEventListener('change', (e) => {
            const action = e.target.dataset.action;
            const screenId = e.target.dataset.screenId;
            
            if (action === 'update-interval' && screenId) {
                this.updateInterval(screenId, e.target.value);
            }
        });
        
        // 监听来自background的消息
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (message.type === 'statusUpdate') {
                this.updateScreenStatus(message.screenId, message.status);
            }
        });
    }

    async loadScreens() {
        const result = await chrome.storage.local.get(['screens']);
        this.screens = result.screens || [];
        
        // 如果没有屏幕，创建默认屏幕
        if (this.screens.length === 0) {
            this.screens = [
                {
                    id: 'screen1',
                    name: '屏幕 1',
                    urls: [],
                    interval: 20,
                    status: 'stopped',
                    currentUrlIndex: 0
                }
            ];
            await this.saveScreens();
        }
    }

    async saveScreens() {
        await chrome.storage.local.set({ screens: this.screens });
        // 通知background script更新配置
        chrome.runtime.sendMessage({
            type: 'updateScreens',
            screens: this.screens
        });
    }

    renderScreens() {
        const container = document.getElementById('screensContainer');
        container.innerHTML = '';

        this.screens.forEach(screen => {
            const screenElement = this.createScreenElement(screen);
            container.appendChild(screenElement);
        });
    }

    createScreenElement(screen) {
        const div = document.createElement('div');
        div.className = `screen-item ${screen.status}`;
        div.innerHTML = `
            <div class="screen-header">
                <span class="screen-title">${screen.name}</span>
                <span class="screen-status status-${screen.status}">
                    ${this.getStatusText(screen.status)}
                </span>
            </div>
            
            <div class="screen-controls">
                <button class="btn btn-primary btn-small" data-action="start" data-screen-id="${screen.id}">
                    启动
                </button>
                <button class="btn btn-warning btn-small" data-action="pause" data-screen-id="${screen.id}">
                    暂停
                </button>
                <button class="btn btn-danger btn-small" data-action="stop" data-screen-id="${screen.id}">
                    停止
                </button>
                <button class="btn btn-success btn-small" data-action="add-url" data-screen-id="${screen.id}">
                    添加网页
                </button>
                <button class="btn btn-danger btn-small" data-action="remove-screen" data-screen-id="${screen.id}">
                    删除屏幕
                </button>
            </div>
            
            <div class="interval-control">
                <label>轮播间隔:</label>
                <input type="number" min="5" max="300" value="${screen.interval}" 
                       data-action="update-interval" data-screen-id="${screen.id}">
                <span>秒</span>
            </div>
            
            <div class="urls-list">
                ${screen.urls.map((url, index) => `
                    <div class="url-item ${index === screen.currentUrlIndex ? 'current-url' : ''}">
                        <span class="url-text" title="${url}">${url}</span>
                        <div class="url-actions">
                            ${index === screen.currentUrlIndex && screen.status === 'running' ? 
                                '<span class="current-indicator">当前显示</span>' : ''}
                            <button class="btn btn-danger btn-small" 
                                    data-action="remove-url" data-screen-id="${screen.id}" data-url-index="${index}">
                                删除
                            </button>
                        </div>
                    </div>
                `).join('')}
                ${screen.urls.length === 0 ? '<div class="url-item">暂无网页</div>' : ''}
            </div>
            
            ${screen.status === 'running' && screen.urls.length > 1 ? `
                <div class="rotation-status">
                    <span class="rotation-info">
                        🔄 轮播中 (${screen.currentUrlIndex + 1}/${screen.urls.length}) 
                        - 每${screen.interval}秒切换
                    </span>
                </div>
            ` : ''}
        `;
        return div;
    }

    getStatusText(status) {
        const statusMap = {
            'running': '运行中',
            'paused': '已暂停',
            'stopped': '已停止'
        };
        return statusMap[status] || '未知';
    }

    async startScreen(screenId) {
        const screen = this.screens.find(s => s.id === screenId);
        if (!screen || screen.urls.length === 0) {
            this.showStatus('屏幕没有配置网页，无法启动');
            return;
        }

        screen.status = 'running';
        await this.saveScreens();
        
        // 通知background script启动屏幕
        chrome.runtime.sendMessage({
            type: 'startScreen',
            screenId: screenId
        });
        
        this.renderScreens();
        this.showStatus(`屏幕 ${screen.name} 已启动`);
    }

    async pauseScreen(screenId) {
        const screen = this.screens.find(s => s.id === screenId);
        if (!screen) return;

        screen.status = 'paused';
        await this.saveScreens();
        
        chrome.runtime.sendMessage({
            type: 'pauseScreen',
            screenId: screenId
        });
        
        this.renderScreens();
        this.showStatus(`屏幕 ${screen.name} 已暂停`);
    }

    async stopScreen(screenId) {
        const screen = this.screens.find(s => s.id === screenId);
        if (!screen) return;

        screen.status = 'stopped';
        await this.saveScreens();
        
        chrome.runtime.sendMessage({
            type: 'stopScreen',
            screenId: screenId
        });
        
        this.renderScreens();
        this.showStatus(`屏幕 ${screen.name} 已停止`);
    }

    async startAllScreens() {
        for (const screen of this.screens) {
            if (screen.urls.length > 0) {
                await this.startScreen(screen.id);
            }
        }
        this.showStatus('所有屏幕已启动');
    }

    async stopAllScreens() {
        for (const screen of this.screens) {
            await this.stopScreen(screen.id);
        }
        this.showStatus('所有屏幕已停止');
    }

    async addScreen() {
        const screenId = 'screen' + (Date.now());
        const newScreen = {
            id: screenId,
            name: `屏幕 ${this.screens.length + 1}`,
            urls: [],
            interval: 20,
            status: 'stopped',
            currentUrlIndex: 0
        };
        
        this.screens.push(newScreen);
        await this.saveScreens();
        this.renderScreens();
        this.showStatus('新屏幕已添加');
    }

    async removeScreen(screenId) {
        if (this.screens.length <= 1) {
            this.showStatus('至少需要保留一个屏幕');
            return;
        }
        
        if (confirm('确定要删除这个屏幕吗？')) {
            await this.stopScreen(screenId);
            this.screens = this.screens.filter(s => s.id !== screenId);
            await this.saveScreens();
            this.renderScreens();
            this.showStatus('屏幕已删除');
        }
    }

    showAddUrlModal(screenId) {
        this.currentScreenForUrl = screenId;
        document.getElementById('newUrl').value = '';
        document.getElementById('addUrlModal').style.display = 'block';
    }

    closeModal() {
        document.getElementById('addUrlModal').style.display = 'none';
        this.currentScreenForUrl = null;
    }

    async confirmAddUrl() {
        const url = document.getElementById('newUrl').value.trim();
        if (!url) {
            alert('请输入有效的URL');
            return;
        }

        if (!this.isValidUrl(url)) {
            alert('请输入有效的URL格式');
            return;
        }

        const screen = this.screens.find(s => s.id === this.currentScreenForUrl);
        if (screen) {
            screen.urls.push(url);
            await this.saveScreens();
            this.renderScreens();
            this.showStatus('网页已添加');
        }
        
        this.closeModal();
    }

    async removeUrl(screenId, urlIndex) {
        const screen = this.screens.find(s => s.id === screenId);
        if (!screen) return;

        screen.urls.splice(urlIndex, 1);
        
        // 调整当前URL索引
        if (screen.currentUrlIndex >= screen.urls.length) {
            screen.currentUrlIndex = Math.max(0, screen.urls.length - 1);
        }
        
        await this.saveScreens();
        this.renderScreens();
        this.showStatus('网页已删除');
    }

    async updateInterval(screenId, interval) {
        const screen = this.screens.find(s => s.id === screenId);
        if (!screen) return;

        screen.interval = parseInt(interval);
        await this.saveScreens();
        
        // 如果屏幕正在运行，重新启动以应用新间隔
        if (screen.status === 'running') {
            chrome.runtime.sendMessage({
                type: 'updateInterval',
                screenId: screenId,
                interval: screen.interval
            });
        }
        
        this.showStatus('轮播间隔已更新');
    }

    updateScreenStatus(screenId, status) {
        const screen = this.screens.find(s => s.id === screenId);
        if (screen) {
            screen.status = status.status;
            screen.currentUrlIndex = status.currentUrlIndex || 0;
            this.renderScreens();
        }
    }

    async exportConfig() {
        const config = {
            version: '1.0.0',
            exportTime: new Date().toISOString(),
            screens: this.screens
        };
        
        const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        
        const a = document.createElement('a');
        a.href = url;
        a.download = `screen-config-${new Date().toISOString().split('T')[0]}.json`;
        a.click();
        
        URL.revokeObjectURL(url);
        this.showStatus('配置已导出');
    }

    importConfig() {
        document.getElementById('importFile').click();
    }

    async handleImportFile(event) {
        const file = event.target.files[0];
        if (!file) return;

        try {
            const text = await file.text();
            const config = JSON.parse(text);
            
            if (config.screens && Array.isArray(config.screens)) {
                // 停止所有当前屏幕
                await this.stopAllScreens();
                
                // 导入新配置
                this.screens = config.screens;
                await this.saveScreens();
                this.renderScreens();
                this.showStatus('配置已导入');
            } else {
                throw new Error('无效的配置文件格式');
            }
        } catch (error) {
            alert('导入配置失败: ' + error.message);
        }
        
        // 清空文件输入
        event.target.value = '';
    }

    isValidUrl(string) {
        try {
            new URL(string);
            return true;
        } catch (_) {
            return false;
        }
    }

    showStatus(message) {
        document.getElementById('statusText').textContent = message;
        setTimeout(() => {
            document.getElementById('statusText').textContent = '就绪';
        }, 3000);
    }

    updateStatus() {
        // 定期更新状态显示
        setInterval(() => {
            chrome.runtime.sendMessage({ type: 'getStatus' }, (response) => {
                if (response && response.screens) {
                    response.screens.forEach(screenStatus => {
                        this.updateScreenStatus(screenStatus.id, screenStatus);
                    });
                }
            });
        }, 2000);
    }
}

// 全局实例
let screenManager;

// 页面加载完成后初始化
document.addEventListener('DOMContentLoaded', () => {
    screenManager = new ScreenManager();
});

// 点击模态框外部关闭
window.addEventListener('click', (event) => {
    const modal = document.getElementById('addUrlModal');
    if (event.target === modal) {
        screenManager.closeModal();
    }
});