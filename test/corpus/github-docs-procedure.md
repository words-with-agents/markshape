---
title: Creating a variable for a repository
shortTitle: Create a variable
versions:
  fpt: "*"
  ghes: "*"
---

## Creating a variable

1. On {% data variables.product.prodname_dotcom %}, navigate to the main page of the repository.
1. Under your repository name, click **Settings**.
1. In the sidebar, click **Variables**.

   > [!NOTE]
   > Variables are not masked in logs.

1. Run the command to check the value.

   ```shell
   gh variable list
   ```
