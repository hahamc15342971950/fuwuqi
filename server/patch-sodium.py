# 把 Sodium 变成"服务端可加载"版本：只删掉它的窗口预初始化提供者
# META-INF/services/net.neoforged.neoforgespi.earlywindow.GraphicsBootstrapper
# 这个 provider 会在 mods.toml 被读取之前由 FML 的 ServiceLoader 执行，
# 专用服务端没有 LWJGL，于是 NoClassDefFoundError: org/lwjgl/Version。
import sys, zipfile
src = sys.argv[1]; dst = sys.argv[2]
skip = 'META-INF/services/net.neoforged.neoforgespi.earlywindow.GraphicsBootstrapper'
z = zipfile.ZipFile(src)
o = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist():
    if it.filename == skip:
        continue
    data = z.read(it.filename)
    if it.filename == 'META-INF/neoforge.mods.toml':
        t = data.decode('utf-8')
        head = '[[mods]]\nmodId = "sodium"'
        if head in t and not t.startswith(head + '\nside = "CLIENT"') and (head + '\nside = "CLIENT"') not in t:
            t = t.replace(head, head + '\nside = "CLIENT"', 1)
        data = t.encode('utf-8')
    o.writestr(it, data)
o.close()
print('patched ->', dst)
