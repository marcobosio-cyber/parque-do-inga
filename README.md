# Mini Parque do Ingá

Diorama 3D interativo em WebGL do Parque do Ingá, em Maringá (PR), versão 5. A ortofoto oficial de 2021 da Prefeitura de Maringá, com 13 cm de resolução, é aplicada sobre o relevo real do parque: um MDT suave em grade 180 × 240 (arquivo `assets/terrain_mdt.bin`), numa área de 940 m × 1.260 m. O entorno do parque aparece direto na ortofoto.

**Curadoria de Marco Antonio Bosio**

## Ver online

- Versão de teste: https://parque-inga-teste.agenturl.dev/
- GitHub Pages: https://marcobosio-cyber.github.io/parque-do-inga/ (depois de ativar o Pages em *Settings → Pages*, com a branch `main` e a pasta raiz)

## O que tem

- Portal arquitetônico de entrada, com os dois arcos de madeira laminada, a placa "Parque do Ingá", a guarita e o portão sob o arco
- Jardim Japonês: lago das carpas com pedras, ponte arqueada de madeira, pavilhão retangular, pavilhão hexagonal e lanterna de pedra
- Lago do Ingá em água 3D, com 2 chafarizes
- Deck dos Pedalinhos com 10 pedalinhos, quiosque circular, lanchonete, píer sul e torre de captação
- Gruta Nossa Senhora Aparecida, Locomotiva Maria Fumaça nº 608, CAT (Central de Visitantes) e Museu
- Botões **Dia / Entardecer** e **3D / Ortofoto** (a ortofoto sozinha sobre o relevo)
- 5 vistas rápidas: Geral, Portal, Jardim Japonês, Lago e Pedalinhos, Gruta e Locomotiva
- Bússola que volta ao Norte
- Zoom, mover e girar com mouse ou toque

## Tecnologia

- [Three.js](https://threejs.org/) r170 (WebGL), com OrbitControls, incluídos em `assets/vendor/`
- Página autocontida: nenhum CDN externo, nenhum servidor além de arquivos estáticos
- Todos os caminhos são relativos, então funciona em subpastas como `/parque-do-inga/` no GitHub Pages

## Estrutura

```
index.html                  Página, estilo e interface
app.js                      Cena 3D, controles e animação
assets/park_data.json       Limite do parque, lagos e posição dos pontos de interesse
assets/terrain_mdt.bin      Relevo real (MDT suave, grade 180 × 240)
assets/ortofoto_2021.webp   Ortofoto 2021 (13 cm), 3072 × 4096 px
assets/ortofoto_bump.webp   Mapa de relevo visual da ortofoto
assets/textures/            Texturas das edificações e estruturas
assets/vendor/              Three.js r170 e OrbitControls
```

## Rodar localmente

```bash
git clone https://github.com/marcobosio-cyber/parque-do-inga.git
cd parque-do-inga
python3 -m http.server 8000
# abrir http://localhost:8000
```

A página usa módulos JavaScript, por isso precisa ser servida por HTTP; abrir o `index.html` direto do disco não funciona.

## Créditos e dados abertos

- Ortofoto 2021 (13 cm) e dados do MDT: Prefeitura de Maringá
- Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA
- Texturas: [ambientCG](https://ambientcg.com/) (Lennart Demes), licença CC0
- Three.js: licença MIT, Copyright 2010-2024 Three.js Authors

## Licença

Código sob licença [MIT](LICENSE), Copyright (c) 2026 Marco Antonio Bosio. Os dados e imagens de terceiros seguem as condições de suas fontes, indicadas acima.
