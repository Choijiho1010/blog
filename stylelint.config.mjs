// stylelint 설정: 토큰 외의 값을 막는다
/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-recommended', 'stylelint-config-html/astro'],
  plugins: ['stylelint-declaration-strict-value'],
  ignoreFiles: ['src/styles/tokens.css', 'dist/**', 'dist-preview/**'],
  rules: {
    'selector-pseudo-class-no-unknown': [true, { ignorePseudoClasses: ['global'] }],
    'property-disallowed-list': ['font'],
    'scale-unlimited/declaration-strict-value': [
      [
        '/color$/',
        'fill',
        'stroke',
        'background-color',
        'font-size',
        'font-family',
        'z-index',
        '/^margin/',
        '/^padding/',
        '/gap$/',
        '/radius$/',
      ],
      {
        expandShorthand: true,
        ignoreFunctions: {
          '/color$/': false,
          fill: false,
          stroke: false,
          'background-color': false,
          'font-family': false,
          'z-index': false,
        },
        ignoreValues: ['inherit', 'initial', 'unset', 'transparent', 'currentColor', 'currentcolor', '0', 'auto', 'none'],
        message: '토큰(var(--…))을 쓰세요. 새 값이 필요하면 src/styles/tokens.css에 토큰을 먼저 만드세요.',
      },
    ],
  },
};
