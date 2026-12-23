Invite de commandes (cmd.exe)
cd /d E:\Logiciel_plus\new_version_archive\dist\cuba-tailwind-angular\browser
findstr /m /c:"192.168.1.65" *.js

Résultat : chunk-TDSRFTXO.js — c'est bien le seul fichier qui contient les URLs.






-----------Linux


1. Le nom du fichier change à chaque build. TDSRFTXO est un hash de contenu : si vous modifiez environment.ts et rebuildez, le chunk s'appellera autrement. Pour le retrouver à chaque fois :
cd dist/cuba-tailwind-angular/browser && grep -l "parseur-awp" *.js