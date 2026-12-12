using Microsoft.AspNetCore.Mvc.Testing;

namespace Burrowlord.Web.Tests;

public class StartPageTests
{
	[Test]
	public async Task Root_ShouldServeTheGame()
	{
		await using var factory = new WebApplicationFactory<Program>();

		var page = await factory.CreateClient().GetStringAsync("/");

		await That(page).Contains("<title>Burrowlord</title>");
	}

	[Test]
	public async Task SharedMapLink_ShouldServeTheGame()
	{
		await using var factory = new WebApplicationFactory<Program>();

		var page = await factory.CreateClient().GetStringAsync("/?seed=424242");

		await That(page).Contains("<title>Burrowlord</title>").Because("players share maps as links with the seed in the query");
	}
}
