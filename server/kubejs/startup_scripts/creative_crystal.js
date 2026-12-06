StartupEvents.registry('item', event => {
    // 成品创造水晶
    event.create('kubejs:creative_crystal')
        .displayName('创造水晶')

    // 1-9 重半成品创造水晶
    for (let i = 1; i <= 8; i++) {
        event.create(`kubejs:creative_crystal_${i}`)
            .displayName(`创造水晶（${i}重）`)
    }
})