import { expect, test } from "./fixtures";
import { Plan } from "./pages/plan";
import { Wizard } from "./pages/wizard";

test.use({ mode: "empty" });

test("save, revise and finish a first plan, then reopen it without browser state", async ({
  page,
  browser,
  serverOrigin,
}) => {
  const wizard = new Wizard(page);
  const plan = new Plan(page);

  await wizard.startFromWelcome();
  await expect(page.getByLabel("Household name")).toHaveValue("My household");
  await expect(wizard.firstMonth).toHaveValue("");
  await wizard.enterHousehold({ name: "Maple House", month: "2027-03" });
  await plan.enterAccounts({ cash: "3000", savings: "1200", date: "2027-03-10" });
  await plan.enterTwiceMonthlyPay("2500");
  await wizard.saveAndResume({ reload: true });
  await plan.enterBills({ rent: "1500", internet: "80" });
  await plan.linkInternetAndAddCardService("20");
  await plan.enterSavings({ contribution: "180", reserve: "500" });

  await plan.expectReview({ forecast: "$3,220.00", savings: "$180.00" });
  await plan.reviseContribution("200");
  await plan.expectReview({ forecast: "$3,200.00", savings: "$200.00" });
  await plan.acknowledgeAndFinish();
  await plan.expectDashboard("$100.00");
  await plan.expectOpeningSavings("1200.00");
  await plan.reopenDashboard(browser, serverOrigin, "$100.00");
});
