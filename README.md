# BoviTrack

O BoviTrack ajuda produtores a acompanhar o rebanho e os resultados de cada propriedade. O painel reúne indicadores da fazenda e a previsão do tempo.

[Acessar o BoviTrack](https://bovitrack-xi.vercel.app/)

## Funcionalidades

- Organizar propriedades, lotes e fichas individuais dos animais.
- Registrar vacinações, pesagens e desmamas.
- Acompanhar a produção de leite e a evolução do peso dos animais.
- Comparar receitas e despesas por propriedade.

## Desenvolvimento

A [interface](frontend/) usa React e Vite. A [API](backend/) usa Node.js e Express, com PostgreSQL e Supabase Auth.

Para configurar o ambiente de desenvolvimento, consulte os exemplos da [interface](frontend/.env.example) e da [API](backend/.env.example). Os comandos de execução e testes estão nos respectivos manifestos do [frontend](frontend/package.json) e do [backend](backend/package.json).

Dados meteorológicos fornecidos por [Open-Meteo](https://open-meteo.com/).
