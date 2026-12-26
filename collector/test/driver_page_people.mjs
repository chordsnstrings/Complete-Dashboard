/* Made-up drivers for test/driver_page.test.mjs: names in two parts that no
   other test and no figure contains, so a name on the wrong page is found. */
export const fromPeople = (n) => Array.from({ length: n }, (_, i) => ({ person_id: 501 + i, name: `First${i} Last${i}`, ext_id: `ACCT-${1000 + i}` }));
