const alvo = require('./alvo-v3.json');
const { validarAmbiente, criarEntradaApi } = require('./guarda-v3.cjs');

validarAmbiente(process.env, alvo);

const express = require('../../backend/node_modules/express');
const api = require('../../backend/app');

module.exports = criarEntradaApi(express, api);
