ServerEvents.recipes(event => {
    // 1. 创造水晶：9 个紫颂果
    event.shapeless('kubejs:creative_crystal', [
        '9x minecraft:chorus_fruit'
    ])

    // 2. 1重到8重（9个上一级合成1个下一级）
    for (let i = 1; i <= 8; i++) {
        let inputItem = (i === 1) ? 'kubejs:creative_crystal' : `kubejs:creative_crystal_${i - 1}`
        event.shapeless(`kubejs:creative_crystal_${i}`, [
            `9x ${inputItem}`
        ])
    }

    // 3. 最终成品：9 个八重水晶 → 1 个普通创造马达（进游戏后手动调转速）
    event.shapeless('create:creative_motor', [
        '9x kubejs:creative_crystal_8'
    ])
})