# GoGo-H / 程天科技 H5 抽奖系统

这是一个可线上部署的 H5 抽奖系统，适合 Vercel 或 Render 部署，数据库使用 Supabase。

## 功能清单

- 用户填写姓名、手机号、收货地址即可参与抽奖。
- 每个手机号仅允许参与一次。
- 同一设备 24 小时内仅允许参与一次。
- 同一 IP 短时间内频繁提交会被拦截。
- 抽奖结果永久保存到 Supabase。
- 后台 `/admin` 支持密码登录。
- 后台可查看参与用户、搜索、导出 CSV、标记发奖状态。
- 后台可查看统计面板、活动开关、抽奖模式、奖品库存、概率权重。
- 后台支持“自动概率开奖”和“后台指定开奖”。
- 后台支持上线前清空测试数据、恢复库存、清空指定名单。

## 目录说明

```text
lottery-wheel/
  api/index.js              Vercel/Render 共用接口
  public/index.html         前台 H5
  public/app.js             前台交互
  public/admin.html         后台页面
  public/admin.js           后台交互
  public/styles.css         前后台样式
  supabase/schema.sql       Supabase 建表与抽奖函数
  server.js                 Render 启动入口
  vercel.json               Vercel 路由配置
  package.json              部署脚本
```

## Supabase 配置

1. 打开 Supabase，新建 Project。
2. 进入 `SQL Editor`。
3. 复制并执行：

```text
supabase/schema.sql
```

4. 执行成功后会创建：

表：

- `participants`
- `prizes`
- `activity_settings`
- `designated_prizes`

函数：

- `lottery_participate`
- `lottery_pick_prize`
- `lottery_take_prize`

默认奖品：

| 奖品 | 库存 | 概率权重 |
|---|---:|---:|
| 99京豆 | 50 | 35 |
| 199京豆 | 30 | 20 |
| 200元优惠券 | 20 | 15 |
| 500元优惠券 | 10 | 8 |
| 原装电池一块 | 5 | 3 |
| 体验反馈礼300元 | 6 | 5 |
| 3000元大礼包 | 2 | 1 |
| 再来一次 | 20 | 13 |

概率会在“启用且库存大于0”的奖品池中自动归一化。

## 环境变量

必须配置：

```text
SUPABASE_URL=你的 Supabase Project URL
SUPABASE_SERVICE_ROLE_KEY=你的 Supabase service_role key
ADMIN_PASSWORD=你的后台密码
ADMIN_SESSION_SECRET=一串随机字符串
```

说明：

- `SUPABASE_SERVICE_ROLE_KEY` 只能放在服务端环境变量里，不能写进前端。
- `ADMIN_PASSWORD` 不配置时默认是 `admin123`。
- `ADMIN_SESSION_SECRET` 用于后台登录 Cookie 签名，建议使用 32 位以上随机字符串。

## Vercel 部署

1. 把 `lottery-wheel` 目录作为项目根目录上传到 GitHub。
2. 在 Vercel 新建 Project，Root Directory 选择：

```text
lottery-wheel
```

3. Framework Preset 选择 `Other`。
4. Build Command 留空。
5. Output Directory 留空。
6. 添加环境变量：

```text
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
ADMIN_PASSWORD
ADMIN_SESSION_SECRET
```

7. 部署完成后访问：

前台：

```text
https://xxx.vercel.app
```

后台：

```text
https://xxx.vercel.app/admin
```

## Render 部署

1. 把 `lottery-wheel` 目录上传到 GitHub。
2. 在 Render 新建 `Web Service`。
3. Root Directory 填：

```text
lottery-wheel
```

4. Build Command 留空或填：

```text
npm install
```

5. Start Command：

```text
npm start
```

6. 添加环境变量：

```text
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
ADMIN_PASSWORD
ADMIN_SESSION_SECRET
```

7. 部署完成后访问：

```text
https://你的服务名.onrender.com
https://你的服务名.onrender.com/admin
```

## 后台密码修改

在 Vercel 或 Render 的环境变量里修改：

```text
ADMIN_PASSWORD=新密码
```

修改后重新部署或重启服务。

## 后台功能

后台地址：

```text
/admin
```

默认密码：

```text
admin123
```

建议上线前一定改掉。

后台可操作：

- 查看统计面板
- 开启/关闭活动
- 切换抽奖模式
- 搜索手机号/姓名
- 导出 CSV
- 标记发奖状态
- 修改奖品库存
- 修改中奖概率
- 指定某手机号中奖奖品
- 清空测试数据
- 恢复默认库存

## 抽奖模式

### 自动概率开奖

系统按后台配置的概率权重抽奖。

规则：

- 库存为0的奖品自动退出奖池。
- 未启用的奖品自动退出奖池。
- 概率自动归一化。
- 抽中“再来一次”时，最多追加抽一次。

### 后台指定开奖

后台切换到“后台指定开奖”后，需要在“指定开奖名单”里配置：

- 手机号
- 指定奖品

用户提交该手机号后，会按指定奖品开奖。

如果该手机号没有配置指定奖品，前台会提示联系活动方。

## CSV 导出字段

后台导出的 CSV 包含：

- 姓名
- 手机号
- 地址
- 中奖奖品
- 中奖时间
- 发货状态

## 上线前清空测试数据

进入后台 `/admin`，在“上线前重置”区域操作：

- `删除测试数据/重置中奖记录`
- `恢复奖品库存`
- `清空指定开奖名单`
- `全部重置`

正式活动开始后，请谨慎操作重置功能。

## 重要合规提醒

“体验反馈礼300元”比“评价返300”更稳妥。涉及评价、晒单、返现的活动文案建议先与京东平台规则或采销确认，避免被判定为评价诱导。
