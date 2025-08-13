// ==UserScript==
// @name         MarkDown文档下载器
// @namespace    http://tampermonkey.net/
// @version      2.0
// @description  带配置功能的MarkDown文档下载器，可自定义选择标题和内容元素，手动下载
// @author       You
// @match        https://openportal.t3go.cn/t3op-portal/*
// @match        https://open.ruqimobility.com/doc/web/*
// @match        https://open.saicmobility.com/documentCenter/*
// @grant        none
// @require      https://unpkg.com/turndown/dist/turndown.js
// ==/UserScript==

(function() {
    'use strict';

    // 配置存储key
    const CONFIG_KEY = 't3go_downloader_config';

    // 默认配置
    const DEFAULT_CONFIG = {
        titleSelector: 'h1.title',
        contentSelector: 'main',
        autoDownload: false
    };

    // 当前配置
    let config = loadConfig();
    let isProcessing = false;
    let isSelecting = false;
    let currentSelectingType = null; // 'title' 或 'content'

    // 初始化turndown转换器
    const turndownService = new TurndownService({
        headingStyle: 'atx',
        codeBlockStyle: 'fenced'
    });

    // 自定义转换规则
    turndownService.addRule('customImage', {
        filter: 'img',
        replacement: function(content, node) {
            const alt = node.getAttribute('alt') || '';
            const src = node.getAttribute('src') || '';
            return `![${alt}](${src})`;
        }
    });

    // 增强表格转换规则
    turndownService.addRule('enhancedTable', {
        filter: 'table',
        replacement: function(content, node) {
            return '\n' + convertTableToMarkdown(node) + '\n';
        }
    });

    // 增强代码块转换规则
    turndownService.addRule('enhancedCodeBlock', {
        filter: function(node) {
            return node.nodeName === 'PRE' && node.querySelector('code');
        },
        replacement: function(content, node) {
            const codeElement = node.querySelector('code');
            const language = codeElement.className.match(/language-(\w+)/);
            const lang = language ? language[1] : '';
            const code = codeElement.textContent || codeElement.innerText || '';
            return '\n```' + lang + '\n' + code + '\n```\n';
        }
    });

    // 增强行内代码转换规则
    turndownService.addRule('enhancedInlineCode', {
        filter: function(node) {
            return node.nodeName === 'CODE' && !node.parentNode.matches('pre');
        },
        replacement: function(content, node) {
            const code = node.textContent || node.innerText || '';
            return '`' + code + '`';
        }
    });

    // 表格转换函数
    function convertTableToMarkdown(tableElement) {
        const rows = Array.from(tableElement.querySelectorAll('tr'));
        if (rows.length === 0) return '';

        let markdown = '';
        let hasHeader = false;

        const firstRow = rows[0];
        const firstRowCells = Array.from(firstRow.querySelectorAll('th, td'));
        hasHeader = firstRow.closest('thead') || firstRowCells.some(cell => cell.tagName.toLowerCase() === 'th');

        rows.forEach((row, rowIndex) => {
            const cells = Array.from(row.querySelectorAll('th, td'));
            const cellContents = cells.map(cell => {
                let text = cell.textContent || '';
                text = text.replace(/\s+/g, ' ').trim();
                text = text.replace(/\|/g, '\\|');
                return text;
            });

            if (cellContents.length > 0) {
                markdown += '| ' + cellContents.join(' | ') + ' |\n';

                if (rowIndex === 0 && hasHeader) {
                    const separator = cellContents.map(() => '---').join(' | ');
                    markdown += '| ' + separator + ' |\n';
                }
            }
        });

        return markdown;
    }

    // 配置管理函数
    function loadConfig() {
        try {
            const saved = localStorage.getItem(CONFIG_KEY);
            return saved ? {...DEFAULT_CONFIG, ...JSON.parse(saved)} : DEFAULT_CONFIG;
        } catch (e) {
            console.warn('加载配置失败，使用默认配置:', e);
            return DEFAULT_CONFIG;
        }
    }

    function saveConfig(newConfig) {
        try {
            config = {...config, ...newConfig};
            localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
            console.log('配置已保存:', config);
            return true;
        } catch (e) {
            console.error('保存配置失败:', e);
            return false;
        }
    }

    // 元素选择器生成函数
    function generateSelector(element) {
        if (!element) return '';

        // 如果有id，优先使用id
        if (element.id) {
            return `#${element.id}`;
        }

        // 构建选择器路径，从当前元素向上遍历
        const path = [];
        let current = element;

        while (current && current !== document.body) {
            let selector = current.tagName.toLowerCase();

            // 添加class信息，过滤掉临时高亮类
            if (current.className) {
                const classes = current.className.split(' ').filter(c => c.trim() && c !== 't3go-highlight');
                if (classes.length > 0) {
                    selector += `.${classes[0]}`;
                }
            }

            // 如果当前选择器不唯一，添加nth-child
            const siblings = Array.from(current.parentElement?.children || []).filter(el =>
                el.tagName === current.tagName &&
                (!current.className || el.className === current.className)
            );

            if (siblings.length > 1) {
                const index = siblings.indexOf(current) + 1;
                selector += `:nth-child(${index})`;
            }

            path.unshift(selector);

            // 测试当前路径是否唯一
            const testSelector = path.join(' > ');
            if (document.querySelectorAll(testSelector).length === 1) {
                return testSelector;
            }

            current = current.parentElement;
        }

        return path.join(' > ');
    }

    // 创建配置面板
    function createConfigPanel() {
        // 创建遮罩层
        const overlay = document.createElement('div');
        overlay.id = 't3go-config-overlay';
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 0, 0, 0.7);
            z-index: 99999;
            display: flex;
            justify-content: center;
            align-items: center;
        `;

        // 创建配置面板
        const panel = document.createElement('div');
        panel.style.cssText = `
            background: white;
            border-radius: 8px;
            padding: 24px;
            max-width: 500px;
            width: 90%;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
            max-height: 80vh;
            overflow-y: auto;
        `;

        panel.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
                <h2 style="margin: 0; color: #333; font-size: 20px;">MarkDown下载器配置</h2>
                <button id="close-config" style="border: none; background: none; font-size: 20px; cursor: pointer; color: #666;">×</button>
            </div>

            <div style="margin-bottom: 16px;">
                <label style="display: block; margin-bottom: 8px; font-weight: bold; color: #555;">标题元素选择器:</label>
                <div style="display: flex; gap: 8px;">
                    <input type="text" id="title-selector" value="${config.titleSelector}"
                           style="flex: 1; padding: 8px; border: 1px solid #ddd; border-radius: 4px;"
                           placeholder="例如: h1.title">
                    <button id="select-title" style="padding: 8px 12px; background: #2196F3; color: white; border: none; border-radius: 4px; cursor: pointer;">选择</button>
                </div>
                <small style="color: #666; margin-top: 4px; display: block;">当前将提取: <span id="title-preview">-</span></small>
            </div>

            <div style="margin-bottom: 16px;">
                <label style="display: block; margin-bottom: 8px; font-weight: bold; color: #555;">内容元素选择器:</label>
                <div style="display: flex; gap: 8px;">
                    <input type="text" id="content-selector" value="${config.contentSelector}"
                           style="flex: 1; padding: 8px; border: 1px solid #ddd; border-radius: 4px;"
                           placeholder="例如: main, .content">
                    <button id="select-content" style="padding: 8px 12px; background: #4CAF50; color: white; border: none; border-radius: 4px; cursor: pointer;">选择</button>
                </div>
                <small style="color: #666; margin-top: 4px; display: block;">当前将提取: <span id="content-preview">-</span></small>
            </div>

            <div style="margin-bottom: 20px;">
                <p style="margin: 8px 0; color: #666; font-size: 14px;">
                    💡 提示: 点击"选择"按钮后，在页面上点击想要的元素即可自动获取选择器
                </p>
            </div>

            <div style="display: flex; gap: 12px; justify-content: flex-end;">
                <button id="reset-config" style="padding: 10px 20px; background: #FF9800; color: white; border: none; border-radius: 4px; cursor: pointer;">重置</button>
                <button id="save-config" style="padding: 10px 20px; background: #4CAF50; color: white; border: none; border-radius: 4px; cursor: pointer;">保存</button>
            </div>
        `;

        overlay.appendChild(panel);
        document.body.appendChild(overlay);

        // 更新预览
        updatePreview();

        // 绑定事件
        document.getElementById('close-config').onclick = () => {
            document.body.removeChild(overlay);
        };

        document.getElementById('select-title').onclick = () => {
            startElementSelection('title');
        };

        document.getElementById('select-content').onclick = () => {
            startElementSelection('content');
        };

        document.getElementById('reset-config').onclick = () => {
            document.getElementById('title-selector').value = DEFAULT_CONFIG.titleSelector;
            document.getElementById('content-selector').value = DEFAULT_CONFIG.contentSelector;
            updatePreview();
        };

        document.getElementById('save-config').onclick = () => {
            const newConfig = {
                titleSelector: document.getElementById('title-selector').value,
                contentSelector: document.getElementById('content-selector').value
            };

            if (saveConfig(newConfig)) {
                showNotification('配置已保存', 'success');
                document.body.removeChild(overlay);
            } else {
                showNotification('配置保存失败', 'error');
            }
        };

        // 实时预览
        document.getElementById('title-selector').oninput = updatePreview;
        document.getElementById('content-selector').oninput = updatePreview;

        // 点击遮罩关闭
        overlay.onclick = (e) => {
            if (e.target === overlay) {
                document.body.removeChild(overlay);
            }
        };
    }

    // 更新预览
    function updatePreview() {
        const titleSelector = document.getElementById('title-selector')?.value || config.titleSelector;
        const contentSelector = document.getElementById('content-selector')?.value || config.contentSelector;

        try {
            const titleElement = document.querySelector(titleSelector);
            const contentElement = document.querySelector(contentSelector);

            const titlePreview = document.getElementById('title-preview');
            const contentPreview = document.getElementById('content-preview');

            if (titlePreview) {
                titlePreview.textContent = titleElement ?
                    (titleElement.textContent?.substring(0, 30) + '...' || '找到元素但无文本') :
                    '未找到元素';
                titlePreview.style.color = titleElement ? '#4CAF50' : '#f44336';
            }

            if (contentPreview) {
                contentPreview.textContent = contentElement ?
                    `找到元素 (${contentElement.tagName.toLowerCase()})` :
                    '未找到元素';
                contentPreview.style.color = contentElement ? '#4CAF50' : '#f44336';
            }
        } catch (e) {
            console.warn('预览更新失败:', e);
        }
    }

    // 开始元素选择
    function startElementSelection(type) {
        if (isSelecting) return;

        isSelecting = true;
        currentSelectingType = type;

        // 临时隐藏配置弹框
        const overlay = document.getElementById('t3go-config-overlay');
        if (overlay) {
            overlay.style.display = 'none';
        }

        // 创建选择提示
        const tip = document.createElement('div');
        tip.id = 'element-selection-tip';
        tip.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: #333;
            color: white;
            padding: 12px 20px;
            border-radius: 6px;
            z-index: 100000;
            font-size: 14px;
        `;
        tip.textContent = `请点击页面中的${type === 'title' ? '标题' : '内容'}元素 (按ESC取消)`;
        document.body.appendChild(tip);

        // 添加高亮样式
        const style = document.createElement('style');
        style.id = 'element-selection-style';
        style.textContent = `
            .t3go-highlight {
                outline: 2px solid #FF5722 !important;
                outline-offset: 2px !important;
                cursor: pointer !important;
            }
        `;
        document.head.appendChild(style);

        // 鼠标移动高亮
        const handleMouseOver = (e) => {
            e.target.classList.add('t3go-highlight');
        };

        const handleMouseOut = (e) => {
            e.target.classList.remove('t3go-highlight');
        };

        const handleClick = (e) => {
            e.preventDefault();
            e.stopPropagation();

            const selector = generateSelector(e.target);
            console.log(`选择了${type}元素:`, e.target, '生成的选择器:', selector);

            // 更新配置面板中的输入框
            const inputId = type === 'title' ? 'title-selector' : 'content-selector';
            const input = document.getElementById(inputId);
            if (input) {
                input.value = selector;
                updatePreview();
            }

            stopElementSelection();
            showNotification(`${type === 'title' ? '标题' : '内容'}元素已选择`, 'success');
        };

        const handleKeydown = (e) => {
            if (e.key === 'Escape') {
                stopElementSelection();
                showNotification('已取消选择', 'info');
            }
        };

        // 停止选择
        const stopElementSelection = () => {
            if (!isSelecting) return;

            isSelecting = false;
            currentSelectingType = null;

            // 重新显示配置弹框
            const overlay = document.getElementById('t3go-config-overlay');
            if (overlay) {
                overlay.style.display = 'flex';
            }

            // 移除事件监听
            document.removeEventListener('mouseover', handleMouseOver);
            document.removeEventListener('mouseout', handleMouseOut);
            document.removeEventListener('click', handleClick, true);
            document.removeEventListener('keydown', handleKeydown);

            // 移除高亮样式
            document.querySelectorAll('.t3go-highlight').forEach(el => {
                el.classList.remove('t3go-highlight');
            });

            // 移除样式和提示
            const styleEl = document.getElementById('element-selection-style');
            const tipEl = document.getElementById('element-selection-tip');
            if (styleEl) styleEl.remove();
            if (tipEl) tipEl.remove();
        };

        // 添加事件监听
        document.addEventListener('mouseover', handleMouseOver);
        document.addEventListener('mouseout', handleMouseOut);
        document.addEventListener('click', handleClick, true);
        document.addEventListener('keydown', handleKeydown);

        // 5秒后自动取消
        setTimeout(() => {
            if (isSelecting) {
                stopElementSelection();
                showNotification('选择超时已取消', 'info');
            }
        }, 30000);
    }

    // 识别和修复表格结构 (保持原有逻辑)
    function identifyAndFixTables(htmlContent) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlContent, 'text/html');

        // 查找可能包含表格数据的区域
        const potentialTableSections = Array.from(doc.querySelectorAll('div, section')).filter(el => {
            const children = Array.from(el.children);
            if (children.length < 3) return false;

            const firstChildTagName = children[0].tagName;
            const similarStructure = children.every(child => child.tagName === firstChildTagName);

            const hasCellLikeChildren = children.every(child =>
                child.children.length >= 2 &&
                Array.from(child.children).every(subChild =>
                    subChild.textContent.trim() !== ''
                )
            );

            return similarStructure && hasCellLikeChildren;
        });

        // 转换识别出的结构为表格
        potentialTableSections.forEach(section => {
            const rows = Array.from(section.children);
            if (rows.length < 2) return;

            const table = doc.createElement('table');
            const thead = doc.createElement('thead');
            const tbody = doc.createElement('tbody');

            const headerRow = doc.createElement('tr');
            const headerCells = Array.from(rows[0].children).map(cell => {
                const th = doc.createElement('th');
                th.textContent = cell.textContent.trim();
                return th;
            });

            headerCells.forEach(th => headerRow.appendChild(th));
            thead.appendChild(headerRow);
            table.appendChild(thead);

            for (let i = 1; i < rows.length; i++) {
                const tr = doc.createElement('tr');
                const cells = Array.from(rows[i].children).map(cell => {
                    const td = doc.createElement('td');
                    td.textContent = cell.textContent.trim();
                    return td;
                });

                cells.forEach(td => tr.appendChild(td));
                tbody.appendChild(tr);
            }

            table.appendChild(tbody);
            section.parentNode.replaceChild(table, section);
        });

        return doc.body.innerHTML;
    }

    // 清理文件名中的特殊字符
    function sanitizeFileName(fileName) {
        return fileName.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_').trim();
    }

    // 提取并下载内容
    async function extractAndDownload() {
        if (isProcessing) return;
        isProcessing = true;

        try {
            console.log('开始提取页面内容...');

            // 根据配置获取标题和内容元素
            const titleElement = document.querySelector(config.titleSelector);
            const contentElement = document.querySelector(config.contentSelector);

            if (!contentElement) {
                throw new Error(`未找到内容元素: ${config.contentSelector}`);
            }

            // 获取标题
            const title = titleElement ? titleElement.textContent.trim() : '未命名文档';
            console.log('提取到标题:', title);

            // 获取内容HTML
            let htmlContent = contentElement.innerHTML;
            if (!htmlContent.trim()) {
                throw new Error('内容元素为空');
            }

            console.log('HTML内容长度:', htmlContent.length);

            // 预处理HTML，识别和修复表格结构
            htmlContent = identifyAndFixTables(htmlContent);

            // 转换为markdown
            const markdown = turndownService.turndown(htmlContent);
            console.log('内容已转换为markdown');

            // 创建完整的markdown内容
            const fullMarkdown = `# ${title}\n\n${markdown}`;

            // 创建下载
            const blob = new Blob([fullMarkdown], { type: 'text/markdown;charset=utf-8' });
            const url = URL.createObjectURL(blob);

            const link = document.createElement('a');
            link.href = url;
            link.download = `${sanitizeFileName(title)}.md`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);

            console.log(`已下载: ${title}.md`);
            showNotification(`已下载: ${title}.md`, 'success');

        } catch (error) {
            console.error('提取内容失败:', error);
            showNotification('提取内容失败: ' + error.message, 'error');
        } finally {
            isProcessing = false;
        }
    }

    // 预览markdown内容
    async function previewMarkdown() {
        try {
            const titleElement = document.querySelector(config.titleSelector);
            const contentElement = document.querySelector(config.contentSelector);

            if (!contentElement) {
                throw new Error(`未找到内容元素: ${config.contentSelector}`);
            }

            const title = titleElement ? titleElement.textContent.trim() : '未命名文档';
            let htmlContent = contentElement.innerHTML;
            htmlContent = identifyAndFixTables(htmlContent);
            const markdown = turndownService.turndown(htmlContent);
            const fullMarkdown = `# ${title}\n\n${markdown}`;

            const previewWindow = window.open('', '_blank');
            previewWindow.document.write(`
                <html>
                <head>
                    <title>Markdown 预览 - ${title}</title>
                    <style>
                        body {
                            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                            margin: 0; line-height: 1.6;
                        }
                        .header {
                            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                            color: white; padding: 20px;
                        }
                        .content {
                            padding: 20px; max-width: 1000px; margin: 0 auto;
                        }
                        pre {
                            background: #f8f9fa; padding: 15px; border-radius: 5px;
                            overflow: auto; white-space: pre-wrap; word-wrap: break-word;
                            border: 1px solid #e9ecef;
                        }
                        .config-info {
                            background: #e3f2fd; padding: 12px; border-radius: 4px;
                            margin-bottom: 16px; font-size: 14px;
                        }
                    </style>
                </head>
                <body>
                    <div class="header">
                        <h1>📄 Markdown 预览</h1>
                        <p style="margin: 8px 0 0 0; opacity: 0.9;">MarkDown文档下载器</p>
                    </div>
                    <div class="content">
                        <div class="config-info">
                            <strong>当前配置:</strong><br>
                            标题选择器: <code>${config.titleSelector}</code><br>
                            内容选择器: <code>${config.contentSelector}</code>
                        </div>
                        <pre>${fullMarkdown}</pre>
                    </div>
                </body>
                </html>
            `);
            previewWindow.document.close();

        } catch (error) {
            showNotification('预览失败: ' + error.message, 'error');
        }
    }

    // 显示通知
    function showNotification(message, type = 'info') {
        const notification = document.createElement('div');
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 12px 20px;
            border-radius: 6px;
            color: white;
            font-size: 14px;
            font-weight: 500;
            z-index: 100001;
            max-width: 350px;
            word-wrap: break-word;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
            ${type === 'success' ? 'background: linear-gradient(135deg, #4CAF50, #45a049);' : ''}
            ${type === 'error' ? 'background: linear-gradient(135deg, #f44336, #d32f2f);' : ''}
            ${type === 'info' ? 'background: linear-gradient(135deg, #2196F3, #1976D2);' : ''}
        `;
        notification.textContent = message;
        document.body.appendChild(notification);

        setTimeout(() => {
            if (notification.parentNode) {
                notification.parentNode.removeChild(notification);
            }
        }, 3000);
    }

    // 创建控制按钮
    function createControlButtons() {
        // 创建按钮容器
        const container = document.createElement('div');
        container.style.cssText = `
            position: fixed;
            bottom: 20px;
            right: 20px;
            z-index: 99998;
            display: flex;
            flex-direction: column;
            gap: 8px;
        `;

        // 配置按钮
        const configButton = document.createElement('button');
        configButton.textContent = '⚙️ 配置';
        configButton.style.cssText = `
            padding: 10px 15px;
            background: linear-gradient(135deg, #FF9800, #F57C00);
            color: white;
            border: none;
            border-radius: 6px;
            cursor: pointer;
            font-size: 12px;
            font-weight: bold;
            box-shadow: 0 2px 8px rgba(255, 152, 0, 0.3);
            transition: all 0.2s;
        `;
        configButton.onclick = createConfigPanel;
        configButton.onmouseenter = () => {
            configButton.style.transform = 'translateY(-2px)';
            configButton.style.boxShadow = '0 4px 12px rgba(255, 152, 0, 0.4)';
        };
        configButton.onmouseleave = () => {
            configButton.style.transform = 'translateY(0)';
            configButton.style.boxShadow = '0 2px 8px rgba(255, 152, 0, 0.3)';
        };

        // 预览按钮
        const previewButton = document.createElement('button');
        previewButton.textContent = '👁️ 预览';
        previewButton.style.cssText = `
            padding: 10px 15px;
            background: linear-gradient(135deg, #2196F3, #1976D2);
            color: white;
            border: none;
            border-radius: 6px;
            cursor: pointer;
            font-size: 12px;
            font-weight: bold;
            box-shadow: 0 2px 8px rgba(33, 150, 243, 0.3);
            transition: all 0.2s;
        `;
        previewButton.onclick = previewMarkdown;
        previewButton.onmouseenter = () => {
            previewButton.style.transform = 'translateY(-2px)';
            previewButton.style.boxShadow = '0 4px 12px rgba(33, 150, 243, 0.4)';
        };
        previewButton.onmouseleave = () => {
            previewButton.style.transform = 'translateY(0)';
            previewButton.style.boxShadow = '0 2px 8px rgba(33, 150, 243, 0.3)';
        };

        // 下载按钮
        const downloadButton = document.createElement('button');
        downloadButton.textContent = '📥 下载MD';
        downloadButton.style.cssText = `
            padding: 12px 18px;
            background: linear-gradient(135deg, #4CAF50, #45a049);
            color: white;
            border: none;
            border-radius: 6px;
            cursor: pointer;
            font-size: 13px;
            font-weight: bold;
            box-shadow: 0 2px 8px rgba(76, 175, 80, 0.3);
            transition: all 0.2s;
        `;
        downloadButton.onclick = extractAndDownload;
        downloadButton.onmouseenter = () => {
            downloadButton.style.transform = 'translateY(-2px)';
            downloadButton.style.boxShadow = '0 4px 12px rgba(76, 175, 80, 0.4)';
        };
        downloadButton.onmouseleave = () => {
            downloadButton.style.transform = 'translateY(0)';
            downloadButton.style.boxShadow = '0 2px 8px rgba(76, 175, 80, 0.3)';
        };

        container.appendChild(configButton);
        container.appendChild(previewButton);
        container.appendChild(downloadButton);
        document.body.appendChild(container);
    }

    // 初始化
    function init() {
        // 移除自动下载逻辑，只创建控制按钮
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', createControlButtons);
        } else {
            createControlButtons();
        }

        console.log('MarkDown文档下载器已启动');
        console.log('当前配置:', config);

        // 显示欢迎提示
        setTimeout(() => {
            showNotification('MarkDown下载器已启动，点击配置按钮自定义选择器', 'info');
        }, 1000);
    }

    init();
})();