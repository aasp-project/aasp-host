<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/aasp-lockup-dark.svg">
  <img src="brand/aasp-lockup-light.svg" width="112" alt="AASP">
</picture>

# 应用交付工具包

0.1.0-rc.10 · [English](README.md)

在自己的电脑上运行 Todo 和 Research Workspace。可以先使用独立宿主，再换一个配置目录，在 DSH Web 中打开同一组应用。

![选择应用 交付清单 → 安装到 配置目录 → 打开应用 浏览器](brand/guide.zh-CN.svg)

[安装](#安装与启动) · [模型授权](#核对模型授权) · [回执与恢复](#回执与安装检查) · [查看演示](https://github.com/aasp-project/aasp/blob/main/docs/tour.zh-CN.md)

> [预览文件](https://github.com/aasp-project/aasp/releases/tag/preview-0.1.0) · 请从发行附件选择 `AASP-Public-Preview-0.1.0.zip`，核验 SHA-256 后解压。GitHub 自动生成的源码 ZIP 不含完整交付工具。

首次启动时，在应用中心打开 Todo。应用库显示运行中的应用及其工作区，默认离线配置下模型未启用。

## 安装时发生了什么？

**交付清单**记录相互匹配的应用版本和适配器。安装器先核对这组文件，准备可运行的副本，检查通过后才切换当前选择。**配置目录**保存本地设置和工作区数据，需要妥善保管。

- **离线试用。** 解压预览包，为独立宿主准备一个新的私人配置目录。
- **接入 DSH Web。** 先确认 DSH 可以运行，再为它准备另一份配置目录。
- **查看安装机制。** 对照 [delivery.py](delivery.py) 和组装后的交付清单，查看安装器如何核对文件。

### 从安装到运行

安装器准备配置目录。运行时，宿主把客户端连接到应用实例，并管理实例生命周期。对比宿主时，在各自的配置目录中重复同一项编辑并比较结果。两个目录的数据彼此独立。

[查看 AASP 技术架构总览](https://github.com/aasp-project/aasp/blob/main/brand/overview.zh-CN.svg)

## 第一次启动

从校验后的预览包进入 `dist/delivery`。按下方步骤安装启动，私下记好配置目录，在本机打开终端打印的链接。可以先试一条样例任务，再考虑是否配置模型。

**回退版本和恢复数据是两件事。** 回退应用选择会改变运行的版本。恢复备份会改变现有数据。备份前先停机，保留匹配的工具包。不要让另一个宿主直接使用当前宿主正在运行的配置目录。

## 安装前的准备

Todo 和 Research Workspace 默认使用英文，可选择「中文」。下例使用 `kit_command install` 可直接安装 Todo 0.1.0-rc.15 与 Research 0.1.0-rc.9。加上 --latest 的结果相同。

## 安装与启动

请从主包的 `dist/delivery` 目录执行。在可信本机解压并核对校验和。准备 Python 3.9、Node 24.22.3、npm 11 和 OpenSSL。使用 DSH 时另行安装 0.3.0-rc.2，确保 web 配置和插件管理器可用。

```bash
set -e
shasum -a 256 -c SHA256SUMS || exit 1
profile=$(mktemp -d) || exit 1
printf "%s\n" "$profile"
kit_command() {
  python3 -B delivery.py --home "$profile" --host independent "$@"
}
kit_command install
kit_command account create alice
kit_command verify
kit_command serve --port 34930
```

独立宿主启动链接仅用一次。DSH 链接在会话期间应一直保密。Research 访问码可复用，退出只结束当前会话，会话最长八小时，停机失效。停机后在当前版执行 `kit_command account deny alice account` 暂停账号，`kit_command account rotate alice` 换码并使旧会话失效，`kit_command account allow alice account` 恢复账号。请私下保存新码。换码保留业务数据，兼容版不提供换码。

用 Ctrl+C 停机。妥善保管打印的路径。临时目录可能被系统清理。长期使用请在安装前换成新的私人固定目录，每个宿主单独使用一个目录。

## 核对模型授权

首次运行使用本地样本。启用真实模型前，核对接收方、模型和发送内容。配置目录可能含明文密钥。

## 回执与安装检查

暂停写入，保留配置目录并执行 `kit_command status`。再次操作前先核对保存状态。回退改变版本选择，丢失的数据需要从备份恢复。

[运维手册](OPERATIONS.zh-CN.md) · 账号、工作区、模型授权、Pi、存储和恢复。[分发说明](DISTRIBUTION.md)

---


代码 · [MIT](https://github.com/aasp-project/aasp/blob/main/LICENSES/MIT.txt)　文档 · [CC BY 4.0](https://github.com/aasp-project/aasp/blob/main/LICENSES/CC-BY-4.0.txt)

相关 SDK · [@aasp/application](https://www.npmjs.com/package/@aasp/application)
