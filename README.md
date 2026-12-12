# McTerrain — relieve suave para Minecraft Bedrock

Behavior Pack importable para **Minecraft Bedrock 1.26.50 o posterior**. Suaviza las depresiones de biomas bajos, añade cordilleras onduladas y volcanes de cráter, amplía las cuevas y genera dos complejos mineros con cofres de botín aleatorio.

## Instalar

1. Descarga [`McTerrain-Bedrock-1.26.50.mcpack`](McTerrain-Bedrock-1.26.50.mcpack).
2. Abre el archivo con Minecraft para importarlo.
3. Crea un mundo nuevo y activa **McTerrain — Relieve suave** en **Packs de comportamiento**.
4. Explora terreno nuevo.

No necesita pack de recursos, scripts, trucos ni activar opciones experimentales. En mundos que ya tengan el pack activo, únicamente se modifica terreno de **chunks que aún no se hayan generado**. Haz una copia de seguridad antes de probarlo en un mundo importante.

## Qué genera

- **Llanuras y biomas bajos más suaves:** en llanuras, bosques, sabanas, taigas, junglas y pantanos, rellena depresiones poco profundas hasta una altura ondulada cercana a Y=70, con tierra y césped.
- **Montañas:** crestas amplias de piedra con variación de ruido de baja frecuencia y cumbres nevadas.
- **Volcanes:** conos aislados de basalto, con borde de pizarra negra y un pequeño cráter de magma.
- **Cuevas:** túneles adicionales, geodas de amatista con una abertura ocasional y líquenes luminosos en paredes y techos.
- **Minas nuevas:** una galería con vigas, rieles y faroles, y una sala de prospección con cristales; cada una puede contener un cofre con botín aleatorio.

## Importante: límites del generador de Bedrock

Los packs de datos de Bedrock agregan funciones después del terreno base: **no sustituyen el ruido del generador ni pueden retirar de forma fiable las colinas de Minecraft**. Por eso este pack suaviza los valles **rellenándolos**; no convierte el mundo en superplano ni allana montañas vanilla existentes. Las montañas y los volcanes son relieves añadidos por encima del terreno base. El paisaje natural original y las construcciones del jugador no se recorren ni se reemplazan.

Las reglas solo afectan a chunks nuevos cuando se crean. Cambiar la semilla o activar el pack en un mundo existente no regenera chunks explorados.

## Compilar y validar desde el código

Requiere Node.js 22 o posterior:

```sh
npm ci
npm test
npm run build
```

El comando de compilación regenera el manifiesto, las reglas, las funciones, las dos estructuras NBT `.mcstructure` y el archivo `.mcpack` en la raíz. No hace falta ejecutar código del pack en el juego.

La suite local revisa referencias entre funciones, sintaxis Molang, el NBT de las estructuras, los cofres y el contenido del `.mcpack`. El pack también se comprueba con Minecraft Creator Tools. Estas son validaciones estáticas: este entorno no incluye un cliente de Minecraft Bedrock, así que la generación visual debe comprobarse en el juego con chunks nuevos.
